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
      "queued",
      "processing",
      "ready",
      "failed",
      "needs_review",
    ]),
  })
  .strict();

export const TenderUploadSchema = z
  .object({
    id: EntityIdSchema,
    sourceFileName: NonEmptyTextSchema,
    storedFileName: NonEmptyTextSchema,
    filePath: NonEmptyTextSchema,
    fileHash: z.string().regex(/^[a-fA-F0-9]{64}$/, "Expected a SHA-256 hash"),
    fileSize: z.number().int().positive(),
    mimeType: z.literal("application/pdf"),
    status: z.enum(["uploaded", "queued", "processing", "ready", "failed", "needs_review"]),
    pageCount: z.number().int().nonnegative().default(0),
    createdAt: IsoDateTimeSchema,
  })
  .strict();

export const OcrAttemptSchema = z
  .object({
    engine: z.enum(["paddleocr", "tesseract"]),
    confidence: ConfidenceSchema.optional(),
    qualityScore: ConfidenceSchema,
    accepted: z.boolean(),
  })
  .strict();

export const OcrTextRegionSchema = z
  .object({
    text: NonEmptyTextSchema,
    confidence: ConfidenceSchema.optional(),
    polygon: z.array(z.tuple([z.number(), z.number()])).min(4),
    imageWidth: z.number().positive(),
    imageHeight: z.number().positive(),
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
    pageImagePath: z.string().min(1).optional(),
    imageChecksum: z.string().regex(/^[a-fA-F0-9]{64}$/).optional(),
    processorVersion: z.string().trim().min(1).optional(),
    ocrAttempts: z.array(OcrAttemptSchema).default([]),
    textRegions: z.array(OcrTextRegionSchema).default([]),
    createdAt: IsoDateTimeSchema,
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
    pagesTotal: z.number().int().nonnegative().default(0),
    pagesProcessed: z.number().int().nonnegative().default(0),
    processorVersion: z.string().trim().min(1).optional(),
    errors: z.array(NonEmptyTextSchema).default([]),
  })
  .strict();

/** @typedef {z.infer<typeof TenderSchema>} Tender */
/** @typedef {z.infer<typeof TenderUploadSchema>} TenderUpload */
/** @typedef {z.infer<typeof OcrAttemptSchema>} OcrAttempt */
/** @typedef {z.infer<typeof OcrTextRegionSchema>} OcrTextRegion */
/** @typedef {z.infer<typeof TenderPageSchema>} TenderPage */
/** @typedef {z.infer<typeof ExtractionRunSchema>} ExtractionRun */
