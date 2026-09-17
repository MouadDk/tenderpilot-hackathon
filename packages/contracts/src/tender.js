import { z } from "zod";
import {
  ConfidenceSchema,
  EntityIdSchema,
  IsoDateTimeSchema,
  MoneyMadSchema,
  NonEmptyTextSchema,
} from "./common.js";

export const TenderSchema = z
  .object({
    id: EntityIdSchema,
    reference: NonEmptyTextSchema,
    title: NonEmptyTextSchema,
    contractingAuthority: NonEmptyTextSchema,
    executionLocation: z.string().default(""),
    submissionDeadline: IsoDateTimeSchema.optional(),
    estimatedAmountMad: MoneyMadSchema.optional(),
    sourceFileName: NonEmptyTextSchema,
    fileHash: z.string().regex(/^[a-fA-F0-9]{64}$/, "Expected a SHA-256 hash"),
    pageCount: z.number().int().positive(),
    status: z.enum([
      "uploaded",
      "processing",
      "ready",
      "failed",
      "needs_review",
    ]),
  })
  .strict();

export const TenderPageSchema = z
  .object({
    id: EntityIdSchema,
    tenderId: EntityIdSchema,
    pageNumber: z.number().int().positive(),
    extractionMethod: z.enum(["text", "ocr", "unreadable"]),
    status: z.enum(["pending", "processed", "failed"]),
    text: z.string(),
    confidence: ConfidenceSchema.optional(),
    warnings: z.array(NonEmptyTextSchema).default([]),
  })
  .strict()
  .superRefine((page, context) => {
    if (page.status === "processed" && page.extractionMethod !== "unreadable" && !page.text.trim()) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["text"],
        message: "A processed readable page must contain text",
      });
    }
  });

export const ExtractionRunSchema = z
  .object({
    id: EntityIdSchema,
    tenderId: EntityIdSchema,
    status: z.enum(["queued", "running", "completed", "failed", "needs_review"]),
    startedAt: IsoDateTimeSchema.optional(),
    completedAt: IsoDateTimeSchema.optional(),
    pageIds: z.array(EntityIdSchema).default([]),
    errors: z.array(NonEmptyTextSchema).default([]),
  })
  .strict();

/** @typedef {z.infer<typeof TenderSchema>} Tender */
/** @typedef {z.infer<typeof TenderPageSchema>} TenderPage */
/** @typedef {z.infer<typeof ExtractionRunSchema>} ExtractionRun */

