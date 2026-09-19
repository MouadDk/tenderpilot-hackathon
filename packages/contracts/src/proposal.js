import { z } from "zod";
import {
  EntityIdSchema,
  InternalSourceSchema,
  IsoDateTimeSchema,
  NonEmptyTextSchema,
} from "./common.js";

export const ProposalSectionSchema = z
  .object({
    id: EntityIdSchema,
    proposalId: EntityIdSchema,
    sectionKey: z.string().trim().min(1).regex(/^[a-z_]+$/),
    title: NonEmptyTextSchema,
    order: z.number().int().nonnegative(),
    content: z.string(),
    status: z.enum(["generated", "needs_review", "approved", "rejected"]),
    requirementIds: z.array(EntityIdSchema).default([]),
    evidenceSources: z.array(InternalSourceSchema).default([]),
    // Sources of each paragraph, in order; empty after a human rewrite.
    paragraphSources: z.array(z.array(InternalSourceSchema)).default([]),
    missingItems: z.array(NonEmptyTextSchema).default([]),
    warnings: z.array(NonEmptyTextSchema).default([]),
    lastEditedBy: z.enum(["agent", "human"]),
    version: z.number().int().positive().default(1),
    updatedAt: IsoDateTimeSchema,
  })
  .strict();

export const ProposalSchema = z
  .object({
    id: EntityIdSchema,
    tenderId: EntityIdSchema,
    qualificationId: EntityIdSchema,
    title: NonEmptyTextSchema,
    status: z.enum(["draft", "in_review", "approved", "exported"]),
    sectionIds: z.array(EntityIdSchema).default([]),
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
  })
  .strict();

export const HumanRevisionSchema = z
  .object({
    id: EntityIdSchema,
    proposalSectionId: EntityIdSchema,
    previousContent: z.string(),
    revisedContent: NonEmptyTextSchema,
    instruction: z.string().trim().min(1).optional(),
    createdAt: IsoDateTimeSchema,
  })
  .strict();

export const ComplianceFindingSchema = z
  .object({
    id: EntityIdSchema,
    proposalId: EntityIdSchema,
    proposalSectionId: EntityIdSchema.optional(),
    requirementId: EntityIdSchema.optional(),
    severity: z.enum(["info", "warning", "error", "blocker"]),
    code: z.string().trim().min(1).regex(/^[A-Z0-9_]+$/),
    message: NonEmptyTextSchema,
    status: z.enum(["open", "resolved", "accepted_risk"]),
    origin: z.enum(["rule", "model"]).default("rule"),
    repairable: z.boolean().default(false),
    fingerprint: z.string().trim().min(1).optional(),
    quote: z.string().optional(),
    resolutionNote: z.string().optional(),
    createdAt: IsoDateTimeSchema,
  })
  .strict();

/** @typedef {z.infer<typeof ProposalSchema>} Proposal */
/** @typedef {z.infer<typeof ProposalSectionSchema>} ProposalSection */
/** @typedef {z.infer<typeof HumanRevisionSchema>} HumanRevision */
/** @typedef {z.infer<typeof ComplianceFindingSchema>} ComplianceFinding */

