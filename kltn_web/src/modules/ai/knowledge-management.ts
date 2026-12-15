import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { AiKnowledgeStatus, Prisma, type AiKnowledgeDocument } from "@prisma/client";
import { prisma } from "@/lib/db";
import { AppError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { requireKnowledgeManager } from "./knowledge-management-access";
import { KnowledgeDeleteSchema, KnowledgeImportSchema, KnowledgeListSchema, KnowledgePatchSchema, KnowledgeIdSchema } from "./knowledge-management-schema";
import { extractAiDocument } from "./document-extraction";
import { AI_DOCUMENT_MAX_BYTES } from "./document-schema";
import { createAiOperationSignal, AI_DOCUMENT_OPERATION_TIMEOUT_MS, throwIfAiCancelled } from "./cancellation";
import { upsertKnowledgeDocument } from "./knowledge-service";
import { normalizeAiText } from "./scope-policy";
import { KNOWLEDGE_MAX_BYTES } from "./knowledge-ingestion-schema";
import { saveKnowledgeSource, deleteKnowledgeSource } from "./knowledge-source";

export type KnowledgeDuplicate = { id: string; title: string; version: number };
export class KnowledgeDuplicateError extends ConflictError {
  constructor(readonly duplicate: KnowledgeDuplicate) {
    super("Nội dung hoặc tệp này đã có trong kho tri thức. Mở tài liệu đã có thay vì nạp lại.");
  }
}
type SimilarDocument = KnowledgeDuplicate & { status: AiKnowledgeStatus; similarity: number };
const ingestionSummarySelect = { id: true, status: true, totalPages: true, errorMessage: true, indexCursor: true, updatedAt: true } as const;
const metadataSelect = {
  id: true, title: true, sourceUrl: true, description: true,
  status: true, version: true, seriesId: true, supersedesId: true,
  sourceFileName: true, sourceFileSize: true, extractionWarnings: true,
  createdById: true, indexedAt: true,
  createdAt: true, updatedAt: true,
  _count: { select: { chunks: true } },
  ingestion: { select: { ...ingestionSummarySelect,
    pages: { select: { pageNumber: true, status: true, method: true, confidence: true, warnings: true, errorMessage: true }, orderBy: { pageNumber: "asc" } } } },
} satisfies Prisma.AiKnowledgeDocumentSelect;
const editableStatuses = [AiKnowledgeStatus.DRAFT, AiKnowledgeStatus.FAILED];

export function normalizeKnowledgeContent(text: string): string {
  return text.normalize("NFC").replace(/\s+/gu, " ").trim();
}
export function hashKnowledgeContent(text: string): string {
  return createHash("sha256").update(normalizeKnowledgeContent(text), "utf8").digest("hex");
}
function validate<T>(schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } } }, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const fieldErrors = Object.fromEntries(result.error.issues.map((issue) => [String(issue.path[0] ?? "form"), issue.message]));
  throw new ValidationError(result.error.issues[0]?.message ?? "Thông tin tài liệu không hợp lệ.", fieldErrors);
}
function metadata(document: Prisma.AiKnowledgeDocumentGetPayload<{ select: typeof metadataSelect }>) {
  const { _count, ...fields } = document;
  return { ...fields, chunkCount: _count.chunks };
}
async function writeAudit(tx: Prisma.TransactionClient, userId: string, action: string, document: Pick<AiKnowledgeDocument, "id" | "status" | "version">) {
  await tx.auditLog.create({ data: {
    userId, action: `ai.knowledge.${action}`, entityType: "AiKnowledgeDocument", entityId: document.id,
    detail: JSON.stringify({ status: document.status, version: document.version }),
  } });
}
async function lockSeries(tx: Prisma.TransactionClient, key: string) {
  // Serializes only this document series across server instances; released with the transaction.
  // Prisma cannot deserialize PostgreSQL's void return type. Acquire the lock
  // in FROM and select an integer instead, without changing lock semantics.
  await tx.$queryRaw(Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`ai-knowledge:${key}`}))`);
}
async function findDuplicate(contentHash: string, fileHash?: string | null, excludeId?: string) {
  return prisma.aiKnowledgeDocument.findFirst({
    where: { ...(excludeId ? { id: { not: excludeId } } : {}), OR: [{ contentHash }, ...(fileHash ? [{ fileHash }] : [])] },
    select: { id: true, title: true, version: true },
  });
}
function shingles(text: string): Set<string> {
  const words = normalizeAiText(text).split(/[^a-z0-9]+/).filter(Boolean);
  if (words.length < 4) return new Set(words);
  const result = new Set<string>();
  for (let i = 0; i < words.length - 3; i++) result.add(words.slice(i, i + 4).join(" "));
  return result;
}
export function knowledgeContentSimilarity(left: string, right: string) {
  const a = shingles(left), b = shingles(right);
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  for (const item of a) if (b.has(item)) overlap++;
  return overlap / (a.size + b.size - overlap);
}
async function similarDocuments(content: string, excludeId?: string): Promise<SimilarDocument[]> {
  if (!content.trim()) return [];
  // Suggestions only. Bounded recent candidates are not an exhaustive duplicate detector.
  // Sample only for near-duplicate suggestions; full source is always hashed/indexed.
  const candidates = await prisma.$queryRaw<Array<KnowledgeDuplicate & { status: AiKnowledgeStatus; sample: string }>>(Prisma.sql`
    SELECT d.id, d.title, d.version, d.status,
      LEFT(COALESCE(d."contentText", (SELECT string_agg(c.content, E'\n' ORDER BY c."chunkIndex")
        FROM (SELECT content, "chunkIndex" FROM ai_knowledge_chunks WHERE "documentId" = d.id ORDER BY "chunkIndex" LIMIT 30) c), ''), 60000) AS sample
    FROM ai_knowledge_documents d
    WHERE (${excludeId ?? null}::text IS NULL OR d.id <> ${excludeId ?? null}::text)
    ORDER BY d."updatedAt" DESC LIMIT 60`);
  return candidates.map(({ sample, ...candidate }) => ({ ...candidate,
    similarity: Math.round(knowledgeContentSimilarity(content.slice(0, 60_000), sample) * 100) / 100,
  })).filter((item) => item.similarity >= 0.6).sort((a, b) => b.similarity - a.similarity).slice(0, 5);
}
export async function listManagedKnowledge(userId: string, input: unknown) {
  await requireKnowledgeManager(userId);
  const query = validate(KnowledgeListSchema, input);
  const documents = await prisma.aiKnowledgeDocument.findMany({
    where: { ...(query.status ? { status: query.status } : {}), ...(query.q ? { OR: [
      { title: { contains: query.q, mode: "insensitive" } }, { sourceFileName: { contains: query.q, mode: "insensitive" } },
    ] } : {}) }, select: { ...metadataSelect, ingestion: { select: ingestionSummarySelect } }, orderBy: { updatedAt: "desc" }, take: query.limit + 1, skip: query.offset,
  });
  return { documents: documents.slice(0, query.limit).map((document) => metadata({ ...document,
    ingestion: document.ingestion ? { ...document.ingestion, pages: [] } : null })), canManage: true,
    hasMore: documents.length > query.limit };
}
export async function getManagedKnowledge(userId: string, rawId: string) {
  await requireKnowledgeManager(userId);
  const id = validate(KnowledgeIdSchema, rawId);
  const document = await prisma.aiKnowledgeDocument.findUnique({
    where: { id }, select: { ...metadataSelect, contentText: true,
      chunks: { select: { content: true }, orderBy: { chunkIndex: "asc" } } },
  });
  if (!document) throw new NotFoundError("Không tìm thấy tài liệu tri thức.");
  const { chunks, contentText, ...fields } = document;
  const content = contentText ?? (fields.ingestion ? "" : chunks.map((chunk) => chunk.content).join("\n\n"));
  return { document: { ...metadata(fields), contentText: content }, similarDocuments: await similarDocuments(content, id) };
}
export async function importManagedKnowledge(userId: string, rawInput: unknown, file?: File, parentSignal?: AbortSignal) {
  await requireKnowledgeManager(userId);
  const input = validate(KnowledgeImportSchema, rawInput);
  if (file && input.contentText?.trim()) throw new ValidationError("Chọn tệp hoặc nhập nội dung, không gửi đồng thời cả hai.", { contentText: "Chỉ chọn một nguồn nội dung." });
  if (!file && !input.contentText?.trim()) throw new ValidationError("Chọn tài liệu hoặc nhập nội dung.", { contentText: "Nội dung không được để trống." });
  const isPdf = file?.name.toLowerCase().endsWith(".pdf") ?? false;
  if (isPdf && !process.env.CRON_SECRET) throw new AppError("KNOWLEDGE_WORKER_UNAVAILABLE", "Máy chủ chưa cấu hình xử lý nền cho PDF. Quản trị viên cần bật Cron Worker trước khi nạp tài liệu.", 503);
  if (file && (file.size <= 0 || file.size > (isPdf ? KNOWLEDGE_MAX_BYTES : AI_DOCUMENT_MAX_BYTES)
    || file.name.length > 255 || /[\\/\0\r\n]/.test(file.name))) throw new ValidationError("PDF tối đa 50 MB; các tệp khác tối đa 10 MB.", { file: "Dung lượng hoặc tên tệp không hợp lệ." });
  const operation = createAiOperationSignal(parentSignal, AI_DOCUMENT_OPERATION_TIMEOUT_MS);
  let pdfSource: Awaited<ReturnType<typeof saveKnowledgeSource>> | undefined;
  let sourceAttached = false;
  try {
    let fileHash: string | null = null;
    let contentText = input.contentText?.trim() ?? "";
    let warnings: string[] = [];
    if (file) {
      const buffer = Buffer.from(await file.arrayBuffer());
      throwIfAiCancelled(operation.signal);
      fileHash = createHash("sha256").update(buffer).digest("hex");
      const existing = await prisma.aiKnowledgeDocument.findFirst({ where: { fileHash }, select: { id: true, title: true, version: true } });
      if (existing) throw new KnowledgeDuplicateError(existing);
      if (isPdf) pdfSource = await saveKnowledgeSource(buffer);
      else {
        const extracted = await extractAiDocument(buffer, file.name, { signal: operation.signal });
        contentText = extracted.text;
        warnings = extracted.warnings;
      }
    }
    const contentHash = contentText ? hashKnowledgeContent(contentText) : null;
    const duplicate = contentHash ? await findDuplicate(contentHash, fileHash) : null;
    if (duplicate) throw new KnowledgeDuplicateError(duplicate);
    const suggestions = contentText ? await similarDocuments(contentText) : [];
    if (suggestions.length) warnings = [...warnings, "Có tài liệu tương tự. Kiểm tra nội dung tài liệu tương tự; hệ thống không tự xóa hoặc ghi đè."];
    throwIfAiCancelled(operation.signal);
    await requireKnowledgeManager(userId);
    const document = await prisma.$transaction(async (tx) => {
      const originalReference = input.supersedesId
        ? await tx.aiKnowledgeDocument.findUnique({ where: { id: input.supersedesId }, select: { seriesId: true } })
        : null;
      if (fileHash) await lockSeries(tx, `file:${fileHash}`);
      await lockSeries(tx, originalReference?.seriesId ?? input.supersedesId ?? fileHash ?? contentHash!);
      await requireKnowledgeManager(userId);
      const racedDuplicate = await tx.aiKnowledgeDocument.findFirst({ where: { OR: [...(contentHash ? [{ contentHash }] : []), ...(fileHash ? [{ fileHash }] : [])] }, select: { id: true, title: true, version: true } });
      if (racedDuplicate) throw new KnowledgeDuplicateError(racedDuplicate);
      let seriesId: string = randomUUID(), version = 1;
      if (input.supersedesId) {
        const previous = await tx.aiKnowledgeDocument.findUnique({ where: { id: input.supersedesId } });
        if (!previous || previous.status !== "PUBLISHED") throw new ConflictError("Chỉ tạo phiên bản mới từ tài liệu đang được xuất bản.");
        seriesId = previous.seriesId ?? previous.id;
        if (!previous.seriesId) await tx.aiKnowledgeDocument.update({ where: { id: previous.id }, data: { seriesId } });
        const latest = await tx.aiKnowledgeDocument.findFirst({ where: { seriesId }, orderBy: { version: "desc" }, select: { version: true } });
        version = (latest?.version ?? previous.version) + 1;
      }
      throwIfAiCancelled(operation.signal);
      const saved = await tx.aiKnowledgeDocument.create({ data: {
        title: input.title, description: input.description || null,
        contentText, contentHash, fileHash, sourceFileName: file?.name ?? null, sourceFileSize: file?.size ?? null,
        extractionWarnings: warnings, status: "DRAFT", seriesId, version, supersedesId: input.supersedesId ?? null,
        createdById: userId,
        ...(pdfSource ? { ingestion: { create: { ...pdfSource,
          requestedById: userId, embeddingProviders: ["LOCAL"],
        } } } : {}),
      } });
      await writeAudit(tx, userId, "import", saved);
      throwIfAiCancelled(operation.signal);
      return saved;
    });
    sourceAttached = true;
    return { documentId: document.id, status: document.status, warnings, similarDocuments: suggestions };
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      const content = input.contentText;
      if (content) { const duplicate = await findDuplicate(hashKnowledgeContent(content)); if (duplicate) throw new KnowledgeDuplicateError(duplicate); }
      throw new ConflictError("Tài liệu này vừa được nạp bởi một yêu cầu khác. Hãy tải lại danh sách.");
    }
    throw error;
  } finally {
    operation.dispose();
    if (pdfSource && !sourceAttached) await deleteKnowledgeSource(pdfSource);
  }
}

export async function updateManagedKnowledge(userId: string, rawId: string, rawInput: unknown, signal?: AbortSignal) {
  await requireKnowledgeManager(userId);
  const id = validate(KnowledgeIdSchema, rawId), input = validate(KnowledgePatchSchema, rawInput);
  const current = await prisma.aiKnowledgeDocument.findUnique({ where: { id } });
  if (!current) throw new NotFoundError("Không tìm thấy tài liệu tri thức.");
  const ingestion = await prisma.aiKnowledgeIngestion.findUnique({ where: { documentId: id }, select: { id: true } });
  if (ingestion && input.contentText !== undefined && input.contentText !== current.contentText) throw new ConflictError("Tài liệu PDF được quản lý theo từng trang. Hãy sửa nội dung tại trang cần kiểm tra.");
  if (!editableStatuses.includes(current.status as typeof editableStatuses[number])) throw new ConflictError("Chỉ sửa tài liệu nháp hoặc xử lý thất bại. Tạo phiên bản mới để thay tài liệu đã xuất bản.");
  const contentHash = input.contentText ? hashKnowledgeContent(input.contentText) : current.contentHash;
  if (contentHash) { const duplicate = await findDuplicate(contentHash, null, id); if (duplicate) throw new KnowledgeDuplicateError(duplicate); }
  const suggestions = input.contentText ? await similarDocuments(input.contentText, id) : [];
  throwIfAiCancelled(signal);
  await requireKnowledgeManager(userId);
  try {
    const document = await prisma.$transaction(async (tx) => {
      if (ingestion) {
        const owned = await tx.aiKnowledgeIngestion.updateMany({ where: { id: ingestion.id, status: { in: ["READY", "REVIEW", "FAILED"] },
          OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }] }, data: { chunksPrepared: false, indexCursor: 0,
            requestedById: userId, embeddingProviders: ["LOCAL"],
          } });
        if (!owned.count) throw new ConflictError("PDF đang được xử lý. Hãy chờ hoàn tất trước khi sửa thông tin.");
      }
      await requireKnowledgeManager(userId);
      const updated = await tx.aiKnowledgeDocument.updateMany({
        where: { id, status: { in: editableStatuses }, updatedAt: current.updatedAt },
        data: { ...input,
          description: input.description === "" ? null : input.description,
          contentHash,
          ...(input.contentText && contentHash !== current.contentHash ? { fileHash: null } : {}), status: "DRAFT" },
      });
      if (updated.count !== 1) throw new ConflictError("Tài liệu đã thay đổi. Tải lại trước khi lưu.");
      const saved = await tx.aiKnowledgeDocument.findUniqueOrThrow({ where: { id } });
      await writeAudit(tx, userId, "update", saved);
      throwIfAiCancelled(signal);
      return saved;
    });
    return { documentId: document.id, status: document.status, warnings: suggestions.length ? ["Có tài liệu tương tự; kiểm tra nội dung tài liệu tương tự."] : [], similarDocuments: suggestions };
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") throw new ConflictError("Nội dung vừa được nạp bởi một yêu cầu khác. Tải lại danh sách.");
    throw error;
  }
}

export async function indexManagedKnowledge(userId: string, rawId: string, parentSignal?: AbortSignal) {
  await requireKnowledgeManager(userId);
  const id = validate(KnowledgeIdSchema, rawId);
  const operation = createAiOperationSignal(parentSignal, AI_DOCUMENT_OPERATION_TIMEOUT_MS);
  let claimed = false;
  let claimedVersion = 1;
  try {
    const document = await prisma.$transaction(async (tx) => {
      await lockSeries(tx, id);
      await tx.$queryRaw(Prisma.sql`SELECT id FROM ai_knowledge_ingestions WHERE "documentId" = ${id} FOR UPDATE`);
      const draft = await tx.aiKnowledgeDocument.findUnique({ where: { id } });
      if (!draft) throw new NotFoundError("Không tìm thấy tài liệu tri thức.");
      const ingestion = await tx.aiKnowledgeIngestion.findUnique({ where: { documentId: id } });
      if (ingestion && (ingestion.status !== "READY" || !ingestion.totalPages
        || await tx.aiKnowledgePage.count({ where: { ingestionId: ingestion.id, status: "DONE" } }) !== ingestion.totalPages)) {
        throw new ConflictError("Chưa đọc đủ các trang PDF. Sửa các trang lỗi trước khi lập chỉ mục.");
      }
      if (!editableStatuses.includes(draft.status as typeof editableStatuses[number])) throw new ConflictError("Tài liệu không còn là bản nháp hoặc đang được xử lý.");
      if (!draft.contentText?.trim()) throw new ValidationError("Tài liệu không có nội dung để lập chỉ mục.", { contentText: "Nhập nội dung trước khi lưu." });
      throwIfAiCancelled(operation.signal);
      const updated = await tx.aiKnowledgeDocument.updateMany({ where: { id, status: { in: editableStatuses }, updatedAt: draft.updatedAt }, data: { status: "INDEXING" } });
      if (updated.count !== 1) throw new ConflictError("Tài liệu đã thay đổi. Hãy tải lại.");
      await writeAudit(tx, userId, "index", { ...draft, status: "INDEXING" });
      if (ingestion) {
        const providers = ["LOCAL"];
        const resume = ingestion.chunksPrepared && [...ingestion.embeddingProviders].sort().join() === [...providers].sort().join();
        await tx.aiKnowledgeIngestion.update({ where: { id: ingestion.id }, data: {
          status: "INDEXING", embeddingProviders: providers, requestedById: userId,
          indexCursor: resume ? ingestion.indexCursor : 0, chunksPrepared: resume, errorMessage: null, nextRunAt: new Date(),
        } });
      }
      return { ...draft, backgroundIndexing: Boolean(ingestion) };
    });
    if (document.backgroundIndexing) return { documentId: id, status: "INDEXING" as const };
    claimed = true;
    claimedVersion = document.version;
    throwIfAiCancelled(operation.signal);
    await upsertKnowledgeDocument({ id, title: document.title,
      sourceUrl: document.sourceUrl ?? undefined, description: document.description ?? undefined,
      content: document.contentText!,
    }, prisma, { embeddingProviders: ["LOCAL"], requireStatus: "INDEXING", signal: operation.signal });
    throwIfAiCancelled(operation.signal);
    await completeKnowledgeIndexing(userId, document, operation.signal);
    return { documentId: id, status: "PUBLISHED" as const };
  } catch (error) {
    if (claimed) await prisma.$transaction(async (tx) => {
      const failed = await tx.aiKnowledgeDocument.updateMany({ where: { id, status: "INDEXING" }, data: { status: "FAILED" } });
      if (failed.count) await writeAudit(tx, userId, "index_failed", { id, status: "FAILED", version: claimedVersion });
    });
    if (error instanceof AppError) throw error;
    throw new AppError("AI_KNOWLEDGE_INDEX_FAILED", "Không thể lập chỉ mục tài liệu. Bản nháp được giữ lại để thử lại; phiên bản đã xuất bản không bị thay đổi.", 502);
  } finally { operation.dispose(); }
}

export async function completeKnowledgeIndexing(userId: string, document: AiKnowledgeDocument, signal?: AbortSignal,
  lease?: { id: string; leaseToken: string }) {
  await requireKnowledgeManager(userId);
  await prisma.$transaction(async (tx) => {
    if (lease) {
      const owned = await tx.aiKnowledgeIngestion.updateMany({ where: { id: lease.id, status: "INDEXING", leaseToken: lease.leaseToken,
        leaseUntil: { gt: new Date() } }, data: { status: "READY", errorMessage: null } });
      if (!owned.count) throw new ConflictError("Quyền xử lý lập chỉ mục đã thay đổi.");
    }
    await lockSeries(tx, document.seriesId ?? document.id);
    await requireKnowledgeManager(userId);
    const live = await tx.aiKnowledgeDocument.findUnique({ where: { id: document.id } });
    if (!live || live.status !== "INDEXING") throw new ConflictError("Tài liệu đã bị thu hồi hoặc thay đổi trong lúc xử lý.");
    if (document.supersedesId) {
      const predecessor = await tx.aiKnowledgeDocument.findUnique({ where: { id: document.supersedesId } });
      const published = await tx.aiKnowledgeDocument.findFirst({ where: { seriesId: document.seriesId, status: "PUBLISHED", id: { not: document.id } }, select: { id: true } });
      if (!predecessor || predecessor.status !== "PUBLISHED" || published?.id !== predecessor.id) throw new ConflictError("Phiên bản gốc không còn đang xuất bản. Không tự ghi đè phiên bản mới khác.");
      const archived = await tx.aiKnowledgeDocument.updateMany({ where: { id: predecessor.id, status: "PUBLISHED" }, data: { status: "ARCHIVED" } });
      if (!archived.count) throw new ConflictError("Phiên bản gốc đã thay đổi.");
      await writeAudit(tx, userId, "supersede", { ...predecessor, status: "ARCHIVED" });
    }
    throwIfAiCancelled(signal);
    const committed = await tx.aiKnowledgeDocument.updateMany({ where: { id: document.id, status: "INDEXING" }, data: { status: "PUBLISHED", indexedAt: new Date() } });
    if (!committed.count) throw new ConflictError("Tài liệu không còn được phép xuất bản.");
    await writeAudit(tx, userId, "index_ready", { ...document, status: "PUBLISHED" });
    throwIfAiCancelled(signal);
  });
}
export async function archiveManagedKnowledge(userId: string, rawId: string, signal?: AbortSignal) {
  await requireKnowledgeManager(userId);
  const id = validate(KnowledgeIdSchema, rawId);
  throwIfAiCancelled(signal);
  await prisma.$transaction(async (tx) => {
    const document = await tx.aiKnowledgeDocument.findUnique({ where: { id } });
    if (!document) throw new NotFoundError("Không tìm thấy tài liệu tri thức.");
    await lockSeries(tx, document.seriesId ?? id);
    await requireKnowledgeManager(userId);
    throwIfAiCancelled(signal);
    await tx.aiKnowledgeDocument.updateMany({ where: { id, status: { not: "ARCHIVED" } }, data: { status: "ARCHIVED" } });
    await writeAudit(tx, userId, "archive", { ...document, status: "ARCHIVED" });
    throwIfAiCancelled(signal);
  });
  return { documentId: id, status: "ARCHIVED" as const };
}

export async function deleteManagedKnowledge(userId: string, rawInput: unknown, signal?: AbortSignal) {
  await requireKnowledgeManager(userId);
  const ids = [...new Set(validate(KnowledgeDeleteSchema, rawInput).ids)];
  throwIfAiCancelled(signal);
  const pendingSources = await prisma.$transaction(async (tx) => {
    const where = { id: { in: ids } };
    const keys = await tx.aiKnowledgeDocument.findMany({ where, select: { id: true, seriesId: true } });
    if (!keys.length) return [];
    const seriesKeys = keys.map(({ id, seriesId }) => `ai-knowledge:${seriesId ?? id}`);
    // Acquire the series locks in a consistent order before checking for replacements.
    await tx.$queryRaw(Prisma.sql`
      SELECT 1 AS locked
      FROM (SELECT DISTINCT hashtext(key) AS lock_key
        FROM unnest(ARRAY[${Prisma.join(seriesKeys)}]::text[]) AS keys(key) ORDER BY lock_key) AS keys
      CROSS JOIN LATERAL pg_advisory_xact_lock(keys.lock_key)`);
    await requireKnowledgeManager(userId);
    throwIfAiCancelled(signal);
    const documents = await tx.aiKnowledgeDocument.findMany({ where, select: {
      id: true, status: true, version: true,
      ingestion: { select: { storageKey: true, storageDriver: true } },
    } });
    const publishedIds = documents.filter(({ status }) => status === "PUBLISHED").map(({ id }) => id);
    if (publishedIds.length && await tx.aiKnowledgeDocument.findFirst({ where: {
      id: { notIn: ids }, supersedesId: { in: publishedIds }, status: { in: ["DRAFT", "FAILED", "INDEXING"] },
    }, select: { id: true } })) {
      throw new ConflictError("Có phiên bản chưa hoàn tất đang dùng tài liệu đã chọn. Chọn thêm phiên bản đó để xóa cùng.");
    }

    const sources = documents.flatMap((document) => document.ingestion ? [{ ...document, source: document.ingestion }] : []);
    const textDocuments = documents.filter(({ ingestion }) => !ingestion);
    if (textDocuments.length) {
      await tx.aiKnowledgeDocument.deleteMany({ where: { id: { in: textDocuments.map(({ id }) => id) } } });
      for (const document of textDocuments) await writeAudit(tx, userId, "delete", document);
    }
    if (sources.length) {
      // Keep storage references until file deletion succeeds so an interrupted request can be retried.
      await tx.aiKnowledgeDocument.updateMany({ where: { id: { in: sources.map(({ id }) => id) }, status: { not: "ARCHIVED" } }, data: { status: "ARCHIVED" } });
      for (const document of sources) {
        if (document.status !== "ARCHIVED") await writeAudit(tx, userId, "delete_pending", document);
      }
    }
    return sources;
  }, { timeout: 30_000 });

  const pendingIds: string[] = [];
  for (const document of pendingSources) {
    try {
      await deleteKnowledgeSource(document.source);
      await prisma.$transaction(async (tx) => {
        const removed = await tx.aiKnowledgeDocument.deleteMany({ where: { id: document.id, status: "ARCHIVED" } });
        if (removed.count) await writeAudit(tx, userId, "delete", document);
      });
    } catch {
      pendingIds.push(document.id);
    }
  }
  return { deletedIds: ids.filter((id) => !pendingIds.includes(id)), pendingIds };
}
