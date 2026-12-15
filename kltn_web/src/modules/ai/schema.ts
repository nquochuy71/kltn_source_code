import { z } from "zod";
import { AI_PROVIDER_NAMES } from "./provider-catalog";
import { AiChartSchema } from "./chart-schema";
import { AiDocumentMetadataSchema } from "./document-schema";

export const AiDomainSchema = z.enum([
  "system",
  "knowledge",
  "sales",
  "crm",
  "contracts",
  "tasks",
  "finance",
  "hr",
  "out_of_scope",
]);

export const AiIntentSchema = z.enum([
  "GREETING",
  "CAPABILITIES",
  "KNOWLEDGE_SEARCH",
  "DATA_QUERY",
  "OUT_OF_SCOPE",
  "PROMPT_INJECTION",
  "GUIDANCE",
  "EXPLANATION",
  "VISUALIZATION",
  "CLARIFICATION",
  "DOCUMENT_SUMMARY",
]);

export const AI_CHAT_MESSAGE_MAX_LENGTH = 2_000;

export const AiChatRequestSchema = z.object({
  message: z.string().trim().min(1, "Vui lòng nhập câu hỏi.").max(AI_CHAT_MESSAGE_MAX_LENGTH, "Câu hỏi không được vượt quá 2.000 ký tự."),
  conversationId: z.string().trim().min(1).max(64).optional(),
  provider: z.enum(AI_PROVIDER_NAMES).optional(),
  // Location hint only. No DOM text, record/form values, permissions or secrets.
  uiContext: z.object({
    pathname: z.string().max(256).regex(/^\/(?!\/)[a-zA-Z0-9/_-]*$/),
  }).strict().optional(),
});

export const AiConversationIdSchema = z.string().trim().min(1).max(64);

export const AiSourceSchema = z.object({
  title: z.string(),
  kind: z.enum(["erp_data", "knowledge"]),
  reference: z.string().optional(),
  documentId: z.string().trim().min(1).max(100).optional(),
  chunkId: z.string().trim().min(1).max(100).optional(),
  pageNumber: z.number().int().positive().optional(),
  sourceType: z.enum(["uploaded", "managed", "reference"]).optional(),
});

export const AiMutationConfirmationSchema = z.object({
  id: z.string(),
  // Customer, task and dynamic_tool are historical only; backend rejects their actions.
  resource: z.enum(["customer", "task", "dynamic_tool", "dashboard"]),
  action: z.enum(["create", "update", "delete"]),
  summary: z.string(),
  status: z.enum(["pending", "confirmed", "cancelled", "expired"]),
  expiresAt: z.string(),
});

export const AiArtifactSchema = z.object({
  id: z.string(),
  name: z.string(),
  format: z.enum(["xlsx", "pdf", "docx"]),
  size: z.number().int().nonnegative(),
  downloadUrl: z.string(),
});

export const AiChatResponseSchema = z.object({
  requestId: z.string(),
  conversationId: z.string().nullable(),
  answer: z.string(),
  domain: AiDomainSchema,
  intent: AiIntentSchema,
  status: z.enum(["answered", "rejected", "foundation"]),
  sources: z.array(AiSourceSchema),
  confirmations: z.array(AiMutationConfirmationSchema),
  artifacts: z.array(AiArtifactSchema),
  charts: z.array(AiChartSchema).default([]),
  documents: z.array(AiDocumentMetadataSchema).max(1).optional(),
});

export const AiConversationSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  updatedAt: z.string(),
  messageCount: z.number().int().nonnegative(),
  lastMessage: z.string().nullable(),
});

export const AiConversationMessageSchema = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  domain: AiDomainSchema.nullable(),
  status: z.enum(["answered", "rejected", "foundation"]).nullable(),
  sources: z.array(AiSourceSchema),
  confirmations: z.array(AiMutationConfirmationSchema),
  artifacts: z.array(AiArtifactSchema),
  charts: z.array(AiChartSchema).default([]),
  documents: z.array(AiDocumentMetadataSchema).max(1).optional(),
  createdAt: z.string(),
});

export const AiConversationDetailSchema = z.object({
  id: z.string(),
  title: z.string(),
  messages: z.array(AiConversationMessageSchema),
});

export type AiDomain = z.infer<typeof AiDomainSchema>;
export type AiIntent = z.infer<typeof AiIntentSchema>;
export type AiChatRequest = z.infer<typeof AiChatRequestSchema>;
export type AiChatResponse = z.infer<typeof AiChatResponseSchema>;
export type AiSource = z.infer<typeof AiSourceSchema>;
export type AiMutationConfirmation = z.infer<typeof AiMutationConfirmationSchema>;
export type AiArtifact = z.infer<typeof AiArtifactSchema>;
export type AiConversationSummary = z.infer<typeof AiConversationSummarySchema>;
export type AiConversationDetail = z.infer<typeof AiConversationDetailSchema>;
