import { createHash } from "node:crypto";
import OpenAI, { AzureOpenAI } from "openai";
import { z } from "zod";
import { zodResponseFormat } from "openai/helpers/zod";
import {
  RequirementCategorySchema,
  RequirementSeveritySchema,
} from "@tenderpilot/contracts";
import { getAiConfig } from "./config.js";
import { buildExtractorUserPrompt, EXTRACTOR_PROMPT_VERSION, EXTRACTOR_SYSTEM_PROMPT } from "./extractor-prompt.js";
import { buildQualifierPrompt, QUALIFIER_PROMPT_VERSION, QUALIFIER_SYSTEM_PROMPT } from "./qualifier-prompt.js";
import { buildWriterUserPrompt, WRITER_SYSTEM_PROMPT } from "./writer-prompt.js";
import { buildComplianceUserPrompt, COMPLIANCE_SYSTEM_PROMPT } from "./compliance-prompt.js";
import {
  buildConsistencyUserPrompt,
  buildContradictionVerifierPrompt,
  CONSISTENCY_PROMPT_VERSION,
  CONSISTENCY_SYSTEM_PROMPT,
  CONTRADICTION_VERIFIER_PROMPT,
} from "./consistency-prompt.js";

const ExtractedRequirementSchema = z.object({
  statement: z.string(),
  category: RequirementCategorySchema,
  severity: RequirementSeveritySchema,
  sourcePage: z.number().int().positive(),
  sourceExcerpt: z.string(),
  confidence: z.number().min(0).max(1),
  reviewNote: z.string().nullable(),
});

const ExtractorOutputSchema = z.object({
  requirements: z.array(ExtractedRequirementSchema),
  warnings: z.array(z.string()),
});

/**
 * Output caps for GPT-5.5 (organizers: « limitez max_tokens »). Reasoning tokens count in
 * max_completion_tokens, so each cap leaves room for the reasoning and the JSON answer.
 * When a cap is reached the SDK throws LengthFinishReasonError (see failures.js).
 */
export const REASONING_MAX_COMPLETION_TOKENS = {
  qualifier: 6000,
  compliance: 12000,
};

/**
 * The contradiction search is the only GPT-5.5 call that reads the whole tender: its
 * reasoning grows with the number of requirements. Measured: 290 requirements (80 pages)
 * used 6 600 tokens, so the cap leaves twice that margin and follows the document size.
 */
export function consistencyTokenCap(requirementCount) {
  return Math.min(32000, Math.max(8000, 4000 + 40 * requirementCount));
}

const QualifierOutputSchema = z.object({
  status: z.enum(["satisfied", "not_satisfied", "unknown", "needs_review"]),
  sourceIds: z.array(z.string()),
  reason: z.string().min(1),
  confidence: z.number().min(0).max(1),
});

/**
 * Redis cache of LLM answers (cahier, stack: « cache des appels LLM »). Only for calls whose
 * answer depends on nothing but their input (Extractor, Qualifier): the key is the model,
 * the prompt version and the exact messages, so any change in the document, the evidence
 * or the prompt misses the cache. The Writer is never cached: a regeneration must be new.
 * A cache failure never fails the call.
 */
export async function cachedLlmCall(cache, keyParts, compute) {
  if (!cache) return compute();
  const key = `llm:${createHash("sha256").update(JSON.stringify(keyParts)).digest("hex")}`;
  const hit = await cache.get(key).catch(() => null);
  if (hit) return hit;
  const value = await compute();
  await Promise.resolve(cache.set(key, value)).catch(() => {});
  return value;
}

export function createExtractorModelClient({ config = getAiConfig().extractor, cache = null } = {}) {
  const client = new AzureOpenAI({
    apiKey: config.apiKey,
    endpoint: config.endpoint,
    apiVersion: config.apiVersion,
    deployment: config.deployment,
  });

  return {
    model: config.deployment,
    async extract({ pages, feedback = "" }) {
      const messages = [
        { role: "system", content: EXTRACTOR_SYSTEM_PROMPT },
        { role: "user", content: buildExtractorUserPrompt(pages, feedback) },
      ];
      return cachedLlmCall(cache, ["extractor", EXTRACTOR_PROMPT_VERSION, config.deployment, messages], async () => {
        const completion = await client.chat.completions.parse({
          model: config.deployment,
          messages,
          response_format: zodResponseFormat(ExtractorOutputSchema, "tender_requirements"),
          max_tokens: Math.min(config.maxTokens, 12000),
          temperature: 0,
        });
        const message = completion.choices[0]?.message;
        if (message?.refusal) throw new Error(`Extractor refused the request: ${message.refusal}`);
        if (!message?.parsed) throw new Error("Extractor returned no structured output");
        return {
          output: ExtractorOutputSchema.parse(message.parsed),
          model: completion.model || config.deployment,
          usage: completion.usage ?? null,
        };
      });
    },
  };
}

export const WriterOutputSchema = z.object({
  paragraphs: z.array(z.object({
    text: z.string(),
    sourceIds: z.array(z.string()),
  })),
  addressedRequirementIds: z.array(z.string()),
  missingItems: z.array(z.string()),
});

export function createWriterModelClient({ config = getAiConfig().extractor } = {}) {
  const client = new AzureOpenAI({
    apiKey: config.apiKey,
    endpoint: config.endpoint,
    apiVersion: config.apiVersion,
    deployment: config.deployment,
  });

  return {
    model: config.deployment,
    async draft({ input, feedback = "" }) {
      const completion = await client.chat.completions.parse({
        model: config.deployment,
        messages: [
          { role: "system", content: WRITER_SYSTEM_PROMPT },
          { role: "user", content: buildWriterUserPrompt(input, feedback) },
        ],
        response_format: zodResponseFormat(WriterOutputSchema, "proposal_section"),
        max_tokens: Math.min(config.maxTokens, 6000),
        temperature: 0.2,
      });
      const message = completion.choices[0]?.message;
      if (message?.refusal) throw new Error(`Writer refused the request: ${message.refusal}`);
      if (!message?.parsed) throw new Error("Writer returned no structured output");
      return WriterOutputSchema.parse(message.parsed);
    },
  };
}

export const ComplianceReviewOutputSchema = z.object({
  findings: z.array(z.object({
    code: z.enum(["CONTRADICTION_WITH_TENDER", "UNSUPPORTED_CLAIM", "EVASIVE_ANSWER"]),
    requirementId: z.string().nullable(),
    quote: z.string(),
    message: z.string(),
  })),
});

export function createComplianceModelClient({ config = getAiConfig().reasoning } = {}) {
  const client = new OpenAI({ apiKey: config.apiKey, baseURL: config.baseUrl, timeout: 90_000, maxRetries: 1 });
  return {
    model: config.model,
    async review(input) {
      const completion = await client.chat.completions.parse({
        model: config.model,
        messages: [
          { role: "system", content: COMPLIANCE_SYSTEM_PROMPT },
          { role: "user", content: buildComplianceUserPrompt(input) },
        ],
        response_format: zodResponseFormat(ComplianceReviewOutputSchema, "compliance_review"),
        max_completion_tokens: REASONING_MAX_COMPLETION_TOKENS.compliance,
      });
      const message = completion.choices[0]?.message;
      if (message?.refusal) throw new Error(`Compliance refused the request: ${message.refusal}`);
      if (!message?.parsed) throw new Error("Compliance returned no structured output");
      return ComplianceReviewOutputSchema.parse(message.parsed);
    },
  };
}

export function createReasoningClient({ config = getAiConfig().reasoning } = {}) {
  return new OpenAI({ apiKey: config.apiKey, baseURL: config.baseUrl });
}

export function createQualifierModelClient({ config = getAiConfig().reasoning, cache = null } = {}) {
  const client = new OpenAI({ apiKey: config.apiKey, baseURL: config.baseUrl });
  return {
    model: config.model,
    async evaluate({ requirement, evidence, context }) {
      const messages = [
        { role: "system", content: QUALIFIER_SYSTEM_PROMPT },
        { role: "user", content: buildQualifierPrompt(requirement, evidence, context) },
      ];
      return cachedLlmCall(cache, ["qualifier", QUALIFIER_PROMPT_VERSION, config.model, messages], async () => {
        const completion = await client.chat.completions.parse({
          model: config.model,
          messages,
          response_format: zodResponseFormat(QualifierOutputSchema, "evidence_match"),
          max_completion_tokens: REASONING_MAX_COMPLETION_TOKENS.qualifier,
        });
        const message = completion.choices[0]?.message;
        if (message?.refusal) throw new Error(`Qualifier refused the request: ${message.refusal}`);
        if (!message?.parsed) throw new Error("Qualifier returned no structured output");
        return QualifierOutputSchema.parse(message.parsed);
      });
    },
  };
}

const ConsistencyOutputSchema = z.object({
  contradictions: z.array(z.object({
    requirementIds: z.array(z.string()),
    subject: z.string(),
    explanation: z.string(),
    question: z.string(),
    confidence: z.number().min(0).max(1),
  })),
});

const ContradictionVerdictSchema = z.object({
  sameObject: z.boolean(),
  objectA: z.string(),
  objectB: z.string(),
});

/**
 * GPT-5.5 proposes contradictions between extracted requirements (reasoning over the whole
 * file); GPT-4.1 verifies each candidate on its two passages only (a classification); the
 * code validates both answers.
 */
export function createConsistencyModelClient({ config = getAiConfig().reasoning, verifierConfig = getAiConfig().extractor, cache = null } = {}) {
  const client = new OpenAI({ apiKey: config.apiKey, baseURL: config.baseUrl, timeout: 120_000, maxRetries: 1 });
  const verifier = new AzureOpenAI({
    apiKey: verifierConfig.apiKey,
    endpoint: verifierConfig.endpoint,
    apiVersion: verifierConfig.apiVersion,
    deployment: verifierConfig.deployment,
  });
  return {
    model: config.model,
    async verifyContradiction({ left, right }) {
      const messages = [
        { role: "system", content: CONTRADICTION_VERIFIER_PROMPT },
        { role: "user", content: buildContradictionVerifierPrompt(left, right) },
      ];
      return cachedLlmCall(cache, ["contradiction-verifier", CONSISTENCY_PROMPT_VERSION, verifierConfig.deployment, messages], async () => {
        const completion = await verifier.chat.completions.parse({
          model: verifierConfig.deployment,
          messages,
          response_format: zodResponseFormat(ContradictionVerdictSchema, "contradiction_verdict"),
          max_tokens: 300,
          temperature: 0,
        });
        const parsed = completion.choices[0]?.message?.parsed;
        if (!parsed) throw new Error("Contradiction verifier returned no structured output");
        return ContradictionVerdictSchema.parse(parsed);
      });
    },
    async findContradictions({ requirements }) {
      const messages = [
        { role: "system", content: CONSISTENCY_SYSTEM_PROMPT },
        { role: "user", content: buildConsistencyUserPrompt(requirements) },
      ];
      const output = await cachedLlmCall(cache, ["consistency", CONSISTENCY_PROMPT_VERSION, config.model, messages], async () => {
        const completion = await client.chat.completions.parse({
          model: config.model,
          messages,
          response_format: zodResponseFormat(ConsistencyOutputSchema, "cps_contradictions"),
          max_completion_tokens: consistencyTokenCap(requirements.length),
        });
        const message = completion.choices[0]?.message;
        if (message?.refusal) throw new Error(`Consistency check refused the request: ${message.refusal}`);
        if (!message?.parsed) throw new Error("Consistency check returned no structured output");
        return ConsistencyOutputSchema.parse(message.parsed);
      });
      return output.contradictions;
    },
  };
}

export function createEmbeddingClient({ config = getAiConfig() } = {}) {
  const client = new OpenAI({ apiKey: config.reasoning.apiKey, baseURL: config.reasoning.baseUrl });
  return {
    model: config.embeddings.model,
    dimensions: config.embeddings.dimensions,
    async embed(input) {
      const response = await client.embeddings.create({
        model: config.embeddings.model,
        input,
        dimensions: config.embeddings.dimensions,
      });
      return response.data.map((item) => item.embedding);
    },
  };
}
