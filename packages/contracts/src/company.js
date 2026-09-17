import { z } from "zod";
import {
  EntityIdSchema,
  IsoDateSchema,
  MoneyMadSchema,
  NonEmptyTextSchema,
} from "./common.js";

export const CompanyDocumentSchema = z
  .object({
    id: EntityIdSchema,
    type: z.enum([
      "tax_certificate",
      "social_security_certificate",
      "commercial_register",
      "professional_insurance",
      "declaration_on_honour",
      "certification",
      "financial_statement",
      "completion_certificate",
      "other",
    ]),
    title: NonEmptyTextSchema,
    fileName: NonEmptyTextSchema,
    status: z.enum(["available", "missing", "expired", "needs_review"]),
    issuedAt: IsoDateSchema.optional(),
    expiresAt: IsoDateSchema.optional(),
    extractedText: z.string().optional(),
    metadata: z.record(z.unknown()).default({}),
  })
  .strict();

export const ReferenceProjectSchema = z
  .object({
    id: EntityIdSchema,
    client: NonEmptyTextSchema,
    sector: NonEmptyTextSchema,
    title: NonEmptyTextSchema,
    description: z.string().default(""),
    amountHtMad: MoneyMadSchema,
    startYear: z.number().int().min(1900).max(2200),
    durationMonths: z.number().int().positive(),
    hasCompletionCertificate: z.boolean(),
    keywords: z.array(NonEmptyTextSchema).default([]),
  })
  .strict();

export const TeamMemberSchema = z
  .object({
    id: EntityIdSchema,
    initials: NonEmptyTextSchema,
    role: NonEmptyTextSchema,
    yearsExperience: z.number().int().nonnegative(),
    degree: NonEmptyTextSchema,
    certifications: z.array(NonEmptyTextSchema).default([]),
    languages: z.array(NonEmptyTextSchema).default([]),
  })
  .strict();

export const CompanyProfileSchema = z
  .object({
    id: EntityIdSchema,
    legalName: NonEmptyTextSchema,
    legalForm: NonEmptyTextSchema,
    identifiers: z.record(NonEmptyTextSchema).default({}),
    headquarters: NonEmptyTextSchema,
    establishedYear: z.number().int().min(1800).max(2200),
    employeeCount: z.number().int().nonnegative(),
    annualRevenueHtMad: z.record(MoneyMadSchema).default({}),
    certifications: z.array(NonEmptyTextSchema).default([]),
    sectors: z.array(NonEmptyTextSchema).default([]),
    documentIds: z.array(EntityIdSchema).default([]),
    referenceIds: z.array(EntityIdSchema).default([]),
    teamMemberIds: z.array(EntityIdSchema).default([]),
  })
  .strict();

/** @typedef {z.infer<typeof CompanyProfileSchema>} CompanyProfile */
/** @typedef {z.infer<typeof CompanyDocumentSchema>} CompanyDocument */
/** @typedef {z.infer<typeof ReferenceProjectSchema>} ReferenceProject */
/** @typedef {z.infer<typeof TeamMemberSchema>} TeamMember */

