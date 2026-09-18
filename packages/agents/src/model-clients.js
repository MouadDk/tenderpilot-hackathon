import OpenAI, { AzureOpenAI } from "openai";
import { z } from "zod";
import { zodResponseFormat } from "openai/helpers/zod";
import {
  RequirementCategorySchema,
  RequirementSeveritySchema,
} from "@tenderpilot/contracts";
import { getAiConfig } from "./config.js";
import { buildExtractorUserPrompt, EXTRACTOR_SYSTEM_PROMPT } from "./extractor-prompt.js";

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

export function createExtractorModelClient({ config = getAiConfig().extractor } = {}) {
  const client = new AzureOpenAI({
    apiKey: config.apiKey,
    endpoint: config.endpoint,
    apiVersion: config.apiVersion,
    deployment: config.deployment,
  });

  return {
    model: config.deployment,
    async extract({ pages, feedback = "" }) {
      const completion = await client.chat.completions.parse({
        model: config.deployment,
        messages: [
          { role: "system", content: EXTRACTOR_SYSTEM_PROMPT },
          { role: "user", content: buildExtractorUserPrompt(pages, feedback) },
        ],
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
    },
  };
}

export function createReasoningClient({ config = getAiConfig().reasoning } = {}) {
  return new OpenAI({ apiKey: config.apiKey, baseURL: config.baseUrl });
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
