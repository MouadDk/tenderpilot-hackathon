import { z } from "zod";

export const EntityIdSchema = z
  .string()
  .trim()
  .min(1, "An ID is required")
  .max(120);

export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected a date in YYYY-MM-DD format");

export const IsoDateTimeSchema = z.string().datetime({ offset: true });

export const ConfidenceSchema = z.number().min(0).max(1);

export const MoneyMadSchema = z.number().finite().nonnegative();

export const NonEmptyTextSchema = z.string().trim().min(1);

export const EvidenceStatusSchema = z.enum([
  "satisfied",
  "not_satisfied",
  "unknown",
  "needs_review",
]);

export const SourceKindSchema = z.enum([
  "company_profile",
  "company_document",
  "reference_project",
  "team_member",
  "past_proposal",
  "human_revision",
]);

export const InternalSourceSchema = z
  .object({
    kind: SourceKindSchema,
    id: EntityIdSchema,
    label: NonEmptyTextSchema,
    pageNumber: z.number().int().positive().optional(),
    field: z.string().trim().min(1).optional(),
  })
  .strict();

