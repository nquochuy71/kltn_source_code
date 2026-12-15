import { z } from "zod";

// Independent from interactive chat limits. Never silently truncate source text.
export const KNOWLEDGE_MAX_BYTES = 50 * 1024 * 1024;
export const KNOWLEDGE_MAX_PAGES = 300;
export const KNOWLEDGE_MAX_CHARACTERS = 2_000_000;
export const KNOWLEDGE_PAGE_MAX_CHARACTERS = 60_000;

export const KnowledgePdfResultSchema = z.object({
  name: z.string().min(1).max(255), size: z.number().int().positive().max(KNOWLEDGE_MAX_BYTES),
  format: z.literal("pdf"), totalPages: z.number().int().min(1).max(KNOWLEDGE_MAX_PAGES),
  pageNumber: z.number().int().min(1).max(KNOWLEDGE_MAX_PAGES).optional(),
  text: z.string().max(KNOWLEDGE_PAGE_MAX_CHARACTERS).default(""),
  method: z.enum(["TEXT", "OCR", "MIXED"]).optional(),
  confidence: z.number().min(0).max(100).nullable().optional(),
  needsReview: z.boolean().default(false), warnings: z.array(z.string().max(300)).max(10).default([]),
}).strict();

export const KnowledgePageActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("retry"), pageNumber: z.number().int().min(1).max(KNOWLEDGE_MAX_PAGES).optional() }).strict(),
  z.object({ action: z.literal("review"), pageNumber: z.number().int().min(1).max(KNOWLEDGE_MAX_PAGES),
    content: z.string().max(KNOWLEDGE_PAGE_MAX_CHARACTERS),
    confirmBlank: z.boolean().optional(),
  }).strict(),
]);
