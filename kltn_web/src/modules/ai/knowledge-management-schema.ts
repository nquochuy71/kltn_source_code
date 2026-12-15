import { AiKnowledgeStatus } from "@prisma/client";
import { z } from "zod";
import { KNOWLEDGE_MAX_CHARACTERS } from "./knowledge-ingestion-schema";

export const KnowledgeIdSchema = z.string().trim().min(1).max(100);
export const KnowledgeDeleteSchema = z.object({
  ids: z.array(KnowledgeIdSchema).min(1, "Chọn tài liệu cần xóa.").max(10_100),
}).strict();
export const KnowledgeSaveSchema = z.object({
  title: z.string().trim().min(1, "Nhập tên tài liệu.").max(250),
  description: z.string().trim().max(2000).nullable().optional(),
  contentText: z.string().trim().max(KNOWLEDGE_MAX_CHARACTERS).optional(),
  supersedesId: KnowledgeIdSchema.optional(),
}).strict();
export const KnowledgeImportSchema = KnowledgeSaveSchema;
export const KnowledgePatchSchema = KnowledgeSaveSchema.omit({ supersedesId: true }).partial().extend({
  contentText: z.string().trim().min(1, "Nội dung tài liệu không được để trống.").max(KNOWLEDGE_MAX_CHARACTERS).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "Chưa có thông tin cần cập nhật.");
export const KnowledgeListSchema = z.object({
  q: z.string().trim().max(250).default(""),
  status: z.nativeEnum(AiKnowledgeStatus).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
}).strict();
