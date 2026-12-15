import "server-only";
import { prisma } from "@/lib/db";
import { AppError, ValidationError } from "@/lib/errors";
import { throwIfAiCancelled } from "./cancellation";
import { requireKnowledgeManager } from "./knowledge-management-access";
import { KnowledgeSaveSchema } from "./knowledge-management-schema";
import { importManagedKnowledge, indexManagedKnowledge, updateManagedKnowledge } from "./knowledge-management";

/** Save shared knowledge and make it searchable without a separate approval. */
export async function saveManagedKnowledge(userId: string, rawInput: unknown,
  options: { documentId?: string; file?: File; signal?: AbortSignal } = {}) {
  await requireKnowledgeManager(userId);
  const result = KnowledgeSaveSchema.safeParse(rawInput);
  if (!result.success) throw new ValidationError("Thông tin tài liệu không hợp lệ.",
    Object.fromEntries(result.error.issues.map((issue) => [issue.path.join("."), issue.message])));
  const { supersedesId, ...content } = result.data;
  const saved = options.documentId
    ? await updateManagedKnowledge(userId, options.documentId, content, options.signal)
    : await importManagedKnowledge(userId, { ...content, supersedesId }, options.file, options.signal);
  throwIfAiCancelled(options.signal);
  if (options.file?.name.toLowerCase().endsWith(".pdf")) return saved;
  const ingestion = await prisma.aiKnowledgeIngestion.findUnique({ where: { documentId: saved.documentId }, select: { status: true } });
  // PDF extraction and indexing continue durably in the worker. Unreadable pages
  // still need correction; they are never treated as a partially usable document.
  if (ingestion && ingestion.status !== "READY") return saved;
  try {
    const indexed = await indexManagedKnowledge(userId, saved.documentId, options.signal);
    return { ...saved, status: indexed.status };
  } catch (error) {
    // The record already exists: return its ID so retrying uses PATCH rather than
    // creating a duplicate after an indexing failure. Auth/cancellation still fail.
    if (!(error instanceof AppError) || error.code !== "AI_KNOWLEDGE_INDEX_FAILED") throw error;
    return { ...saved, status: "FAILED" as const, processingError: error.userMessage };
  }
}
