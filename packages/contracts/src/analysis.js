import { z } from "zod";
import {
  ConfidenceSchema,
  EntityIdSchema,
  EvidenceStatusSchema,
  InternalSourceSchema,
  NonEmptyTextSchema,
} from "./common.js";

export const RequirementCategorySchema = z.enum([
  "administrative",
  "financial",
  "technical",
  "reference",
  "team",
  "schedule",
  "contractual",
  "other",
]);

export const RequirementSeveritySchema = z.enum([
  "mandatory",
  "optional",
  "eliminatory",
]);

export const RequirementNatureSchema = z.enum([
  "eligibility",
  "submission_document",
  "contract_commitment",
  "scored_technical",
  "informational",
]);

export const RequirementSchema = z
  .object({
    id: EntityIdSchema,
    tenderId: EntityIdSchema,
    statement: NonEmptyTextSchema,
    category: RequirementCategorySchema,
    severity: RequirementSeveritySchema,
    sourcePage: z.number().int().positive(),
    sourceExcerpt: NonEmptyTextSchema,
    confidence: ConfidenceSchema,
    reviewNote: z.string().trim().min(1).optional(),
  })
  .strict();

export const EvidenceMatchSchema = z
  .object({
    id: EntityIdSchema,
    requirementId: EntityIdSchema,
    status: EvidenceStatusSchema,
    sources: z.array(InternalSourceSchema).default([]),
    reason: NonEmptyTextSchema,
    confidence: ConfidenceSchema,
    matchedValue: z.unknown().optional(),
    requirementNature: RequirementNatureSchema.default("eligibility"),
    actionRequired: z.boolean().default(false),
  })
  .strict()
  .superRefine((match, context) => {
    if (match.status === "satisfied" && match.sources.length === 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["sources"],
        message: "Satisfied evidence must cite at least one internal source",
      });
    }
  });

export const QualificationSchema = z
  .object({
    id: EntityIdSchema,
    tenderId: EntityIdSchema,
    decision: z.enum(["go", "no_go", "needs_review"]),
    score: z.number().min(0).max(100),
    readinessScore: z.number().min(0).max(100).default(0),
    summary: NonEmptyTextSchema,
    blockerRequirementIds: z.array(EntityIdSchema).default([]),
    warnings: z.array(NonEmptyTextSchema).default([]),
    assumptions: z.array(NonEmptyTextSchema).default([]),
    actionItems: z.array(z.object({
      requirementId: EntityIdSchema,
      nature: RequirementNatureSchema,
      message: NonEmptyTextSchema,
      blocking: z.boolean(),
    }).strict()).default([]),
    evidenceMatches: z.array(EvidenceMatchSchema).default([]),
  })
  .strict()
  .superRefine((qualification, context) => {
    if (qualification.decision === "no_go" && qualification.blockerRequirementIds.length === 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["blockerRequirementIds"],
        message: "A no_go decision must identify at least one blocking requirement",
      });
    }
  });

/** @typedef {z.infer<typeof RequirementSchema>} Requirement */
/** @typedef {z.infer<typeof EvidenceMatchSchema>} EvidenceMatch */
/** @typedef {z.infer<typeof QualificationSchema>} Qualification */
