import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { Prisma, type AiKnowledgeIngestion } from "@prisma/client";
import { prisma } from "@/lib/db";
import { AppError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { requireKnowledgeManager } from "./knowledge-management-access";
import { loadKnowledgeSource } from "./knowledge-source";
import { runKnowledgePdfWorker } from "./document-worker";
import { KnowledgeIdSchema } from "./knowledge-management-schema";
import { KnowledgePageActionSchema, KNOWLEDGE_MAX_CHARACTERS } from "./knowledge-ingestion-schema";
import { upsertKnowledgeDocument, backfillKnowledgeEmbeddings } from "./knowledge-service";
import type { EmbeddingProvider } from "./embedding";

const LEASE_MS = 180_000;
type Lease = AiKnowledgeIngestion & { leaseToken: string };
function contentHash(text: string) {
  return createHash("sha256").update(text.normalize("NFC").replace(/\s+/gu, " ").trim()).digest("hex");
}
async function fenced<T>(job: Lease, work: (tx: Prisma.TransactionClient) => Promise<T>) {
  return prisma.$transaction(async (tx) => {
    const owned = await tx.aiKnowledgeIngestion.updateMany({ where: { id: job.id, leaseToken: job.leaseToken,
      leaseUntil: { gt: new Date() }, document: { status: { in: ["DRAFT", "FAILED", "INDEXING"] } } },
    data: { leaseUntil: new Date(Date.now() + LEASE_MS) } });
    if (owned.count !== 1) throw new ConflictError("Quyền xử lý tài liệu đã thay đổi; kết quả cũ không được ghi đè.");
    return work(tx);
  }, { timeout: 30_000 });
}

async function finishExtraction(tx: Prisma.TransactionClient, job: Pick<AiKnowledgeIngestion, "id" | "documentId" | "totalPages" | "requestedById">) {
  const pages = await tx.aiKnowledgePage.findMany({ where: { ingestionId: job.id }, orderBy: { pageNumber: "asc" } });
  if (!job.totalPages || pages.length !== job.totalPages || pages.some((page, i) => page.pageNumber !== i + 1)) {
    throw new ConflictError("Số trang xử lý không khớp bản gốc. Không sử dụng nội dung chưa đầy đủ.");
  }
  if (pages.some((page) => ["QUEUED", "PROCESSING"].includes(page.status))) return;
  if (pages.some((page) => page.status !== "DONE")) {
    await tx.aiKnowledgeIngestion.update({ where: { id: job.id }, data: { status: "REVIEW" } });
    return;
  }
  const text = pages.map((page) => `[Trang ${page.pageNumber}]\n${page.content}`).join("\n\n");
  if (text.length > KNOWLEDGE_MAX_CHARACTERS) throw new ValidationError("Tài liệu vượt 2.000.000 ký tự. Nội dung được giữ theo trang; không tự cắt hoặc xuất bản phần thiếu.");
  if (!pages.some((page) => page.content.trim())) throw new ValidationError("Tài liệu không có nội dung chữ. Không thể xuất bản tài liệu trống.");
  const hash = contentHash(text);
  const duplicate = await tx.aiKnowledgeDocument.findFirst({ where: { id: { not: job.documentId }, contentHash: hash }, select: { id: true } });
  if (duplicate) throw new ConflictError("Nội dung trùng tài liệu đã có trong kho. Bản gốc và kết quả từng trang được giữ để kiểm tra.");
  const warnings = pages.some((page) => page.method !== "TEXT")
    ? ["Tài liệu có trang OCR. Cần đối chiếu điều khoản, số liệu và bảng với bản gốc nếu phát hiện chữ nhận dạng chưa đúng."] : [];
  const requestedById = job.requestedById ?? (await tx.aiKnowledgeDocument.findUniqueOrThrow({
    where: { id: job.documentId }, select: { createdById: true },
  })).createdById;
  if (!requestedById) throw new ConflictError("Mở tài liệu và bấm Lưu để tiếp tục xử lý.");
  await requireKnowledgeManager(requestedById);
  await tx.aiKnowledgeDocument.update({ where: { id: job.documentId }, data: {
    contentText: text, contentHash: hash, extractionWarnings: warnings,
    status: "INDEXING",
  } });
  await tx.aiKnowledgeIngestion.update({ where: { id: job.id }, data: {
    status: "INDEXING", requestedById, embeddingProviders: ["LOCAL"], errorMessage: null,
    chunksPrepared: false, indexCursor: 0, nextRunAt: new Date(),
  } });
  await tx.auditLog.create({ data: { userId: requestedById,
    action: "ai.knowledge.index", entityType: "AiKnowledgeDocument", entityId: job.documentId,
    detail: JSON.stringify({ automatic: true, status: "INDEXING" }),
  } });
}

async function claimJob(): Promise<Lease | null> {
  return prisma.$transaction(async (tx) => {
    const candidates = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT j.id FROM ai_knowledge_ingestions j
      JOIN ai_knowledge_documents d ON d.id = j."documentId"
      WHERE j.status IN ('QUEUED', 'PROCESSING', 'INDEXING') AND j."nextRunAt" <= (NOW() AT TIME ZONE 'UTC')
        AND (j."leaseUntil" IS NULL OR j."leaseUntil" < (NOW() AT TIME ZONE 'UTC'))
        AND d.status IN ('DRAFT', 'FAILED', 'INDEXING')
      ORDER BY j."nextRunAt", j."createdAt" LIMIT 1 FOR UPDATE OF j SKIP LOCKED`);
    if (!candidates[0]) return null;
    const leaseToken = randomUUID();
    const job = await tx.aiKnowledgeIngestion.update({ where: { id: candidates[0].id }, data: {
      leaseToken, leaseUntil: new Date(Date.now() + LEASE_MS), errorMessage: null,
    } });
    // A killed server loses no completed page; only unfinished attempts are recovered.
    await tx.aiKnowledgePage.updateMany({ where: { ingestionId: job.id, status: "PROCESSING", attempts: { lt: 3 } }, data: { status: "QUEUED" } });
    await tx.aiKnowledgePage.updateMany({ where: { ingestionId: job.id, status: "PROCESSING", attempts: { gte: 3 } }, data: {
      status: "FAILED", errorMessage: "Tiến trình dừng nhiều lần ở trang này. Kiểm tra bản gốc rồi thử lại trang.",
    } });
    return { ...job, leaseToken };
  });
}

async function processExtraction(job: Lease, signal: AbortSignal) {
  const document = await prisma.aiKnowledgeDocument.findUniqueOrThrow({ where: { id: job.documentId } });
  const source = await loadKnowledgeSource(job, signal);
  if (job.status === "QUEUED" && job.totalPages) await fenced(job, async (tx) => {
    await tx.aiKnowledgeIngestion.update({ where: { id: job.id }, data: { status: "PROCESSING" } });
  });
  if (!job.totalPages) {
    const info = await runKnowledgePdfWorker(source, document.sourceFileName ?? "source.pdf", undefined, { signal });
    await fenced(job, async (tx) => {
      await tx.aiKnowledgeIngestion.update({ where: { id: job.id }, data: { totalPages: info.totalPages, status: "PROCESSING" } });
      await tx.aiKnowledgePage.createMany({ data: Array.from({ length: info.totalPages }, (_, i) => ({ ingestionId: job.id, pageNumber: i + 1 })), skipDuplicates: true });
    });
    job.totalPages = info.totalPages;
  }
  const started = Date.now();
  for (let processed = 0; processed < 4 && Date.now() - started < 45_000; processed++) {
    signal.throwIfAborted();
    const page = await fenced(job, async (tx) => {
      const queued = await tx.aiKnowledgePage.findFirst({ where: { ingestionId: job.id, status: "QUEUED" }, orderBy: { pageNumber: "asc" } });
      if (!queued) return null;
      await tx.aiKnowledgePage.update({ where: { id: queued.id }, data: { status: "PROCESSING", attempts: { increment: 1 }, errorMessage: null } });
      return queued;
    });
    if (!page) break;
    try {
      const result = await runKnowledgePdfWorker(source, document.sourceFileName ?? "source.pdf", page.pageNumber, { signal });
      if (result.pageNumber !== page.pageNumber || result.totalPages !== job.totalPages) throw new ValidationError("Kết quả trang không khớp bản gốc.");
      await fenced(job, async (tx) => {
        await tx.aiKnowledgePage.update({ where: { id: page.id }, data: { status: result.needsReview ? "REVIEW" : "DONE",
          content: result.text, method: result.method, confidence: result.confidence, warnings: result.warnings } });
      });
    } catch (error) {
      if (signal.aborted) throw error;
      const busy = error instanceof AppError && error.code === "DOCUMENT_BUSY";
      await fenced(job, async (tx) => {
        await tx.aiKnowledgePage.update({ where: { id: page.id }, data: { status: busy ? "QUEUED" : "FAILED",
          errorMessage: busy ? null : error instanceof AppError ? error.userMessage : "Không đọc được trang. Kiểm tra bản gốc và thử lại trang này." } });
      });
      if (busy) break;
    }
  }
  await fenced(job, (tx) => finishExtraction(tx, job));
}

async function processIndexing(job: Lease, signal: AbortSignal) {
  if (!job.requestedById) throw new ConflictError("Chưa xác định người lưu tài liệu để lập chỉ mục.");
  await requireKnowledgeManager(job.requestedById);
  const document = await prisma.aiKnowledgeDocument.findUniqueOrThrow({ where: { id: job.documentId } });
  if (document.status !== "INDEXING") throw new ConflictError("Tài liệu không còn chờ xuất bản.");
  if (!job.chunksPrepared) {
    const pages = await prisma.aiKnowledgePage.findMany({ where: { ingestionId: job.id }, orderBy: { pageNumber: "asc" } });
    if (pages.length !== job.totalPages || pages.some((page, i) => page.status !== "DONE" || page.pageNumber !== i + 1)) throw new ConflictError("Chưa kiểm tra đủ trang.");
    await upsertKnowledgeDocument({ id: document.id, title: document.title,
      sourceUrl: document.sourceUrl ?? undefined, description: document.description ?? undefined,
      content: pages.filter((page) => page.content.trim()).map((page) => `[Trang ${page.pageNumber}]\n${page.content}`),
    }, prisma, { prepareOnly: true, requireStatus: "INDEXING", signal });
    await fenced(job, async (tx) => { await tx.aiKnowledgeIngestion.update({ where: { id: job.id }, data: { chunksPrepared: true } }); });
  }
  const started = Date.now();
  const chunks = await prisma.aiKnowledgeChunk.findMany({ where: { documentId: job.documentId, chunkIndex: { gte: job.indexCursor } }, orderBy: { chunkIndex: "asc" }, take: 12 });
  for (const chunk of chunks) {
    await requireKnowledgeManager(job.requestedById);
    await backfillKnowledgeEmbeddings(prisma, job.embeddingProviders as EmbeddingProvider[], [chunk.id], { signal });
    await fenced(job, async (tx) => { await tx.aiKnowledgeIngestion.update({ where: { id: job.id }, data: { indexCursor: chunk.chunkIndex + 1 } }); });
    job.indexCursor = chunk.chunkIndex + 1;
    if (Date.now() - started > 45_000) return;
  }
  const remaining = await prisma.aiKnowledgeChunk.count({ where: { documentId: job.documentId, chunkIndex: { gte: job.indexCursor } } });
  if (remaining) return;
  const { completeKnowledgeIndexing } = await import("./knowledge-management");
  await completeKnowledgeIndexing(job.requestedById, document, signal, job);
}

/** Two document lanes, no global series lock. Errors are isolated to their own PDF/page. */
export async function processKnowledgeIngestions() {
  const results = await Promise.allSettled(Array.from({ length: 2 }, async () => {
    const job = await claimJob();
    if (!job) return "IDLE";
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(new Error("Knowledge worker deadline")), 170_000);
    let renewing = false;
    const heartbeat = setInterval(() => {
      if (renewing) return;
      renewing = true;
      void prisma.aiKnowledgeIngestion.updateMany({ where: { id: job.id, leaseToken: job.leaseToken, leaseUntil: { gt: new Date() } },
        data: { leaseUntil: new Date(Date.now() + LEASE_MS) } })
        .then((value) => { if (!value.count) controller.abort(); })
        .catch(() => controller.abort()).finally(() => { renewing = false; });
    }, 15_000);
    try {
      if (job.status === "INDEXING") await processIndexing(job, controller.signal);
      else await processExtraction(job, controller.signal);
      return "PROCESSED";
    } catch (error) {
      if (error instanceof AppError && error.code === "DOCUMENT_BUSY") return "DEFERRED";
      await fenced(job, async (tx) => {
        const indexing = job.status === "INDEXING";
        await tx.aiKnowledgeIngestion.update({ where: { id: job.id }, data: { status: indexing ? "READY" : "FAILED",
          errorMessage: error instanceof AppError ? error.userMessage : "Xử lý bị gián đoạn. Kết quả từng trang đã lưu được giữ lại; có thể thử lại." } });
        if (indexing) await tx.aiKnowledgeDocument.updateMany({ where: { id: job.documentId, status: "INDEXING" }, data: { status: "FAILED" } });
        await tx.auditLog.create({ data: { action: "ai.knowledge.processing_failed", entityType: "AiKnowledgeDocument", entityId: job.documentId,
          detail: JSON.stringify({ phase: indexing ? "INDEXING" : "EXTRACTION" }) } });
      }).catch(() => undefined); // A lost lease must never overwrite the new owner's result.
      return "FAILED";
    } finally {
      clearTimeout(deadline); clearInterval(heartbeat);
      await prisma.aiKnowledgeIngestion.updateMany({ where: { id: job.id, leaseToken: job.leaseToken },
        data: { leaseToken: null, leaseUntil: null, nextRunAt: new Date(Date.now() + 1_000) } });
    }
  }));
  return { processed: results.filter((item) => item.status === "fulfilled" && item.value === "PROCESSED").length,
    deferred: results.filter((item) => item.status === "fulfilled" && item.value === "DEFERRED").length,
    failed: results.filter((item) => item.status === "rejected" || item.value === "FAILED").length };
}

export async function getKnowledgePage(userId: string, rawId: string, rawPage: unknown) {
  await requireKnowledgeManager(userId);
  const id = KnowledgeIdSchema.parse(rawId);
  const pageNumber = Number(rawPage);
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 300) throw new ValidationError("Số trang không hợp lệ.");
  const page = await prisma.aiKnowledgePage.findFirst({ where: { pageNumber, ingestion: { documentId: id } } });
  if (!page) throw new NotFoundError("Không tìm thấy trang tài liệu.");
  return { page };
}

export async function actOnKnowledgePage(userId: string, rawId: string, input: unknown) {
  await requireKnowledgeManager(userId);
  const id = KnowledgeIdSchema.parse(rawId), action = KnowledgePageActionSchema.safeParse(input);
  if (!action.success) throw new ValidationError("Thông tin kiểm tra trang không hợp lệ.");
  return prisma.$transaction(async (tx) => {
    const claim = await tx.aiKnowledgeIngestion.updateMany({ where: { documentId: id,
      status: { in: ["READY", "REVIEW", "FAILED"] }, OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }],
      document: { status: { in: ["DRAFT", "FAILED"] } } }, data: { updatedAt: new Date() } });
    if (claim.count !== 1) throw new ConflictError("Tài liệu đang được xử lý hoặc không còn là bản nháp. Tải lại trước khi thao tác.");
    await requireKnowledgeManager(userId);
    const job = await tx.aiKnowledgeIngestion.findUniqueOrThrow({ where: { documentId: id } });
    const value = action.data;
    if (value.action === "retry") {
      const retried = await tx.aiKnowledgePage.updateMany({ where: { ingestionId: job.id,
        ...(value.pageNumber ? { pageNumber: value.pageNumber } : {}), status: { in: ["FAILED", "REVIEW", "PROCESSING"] } },
      data: { status: "QUEUED", errorMessage: null, attempts: 0, editedAt: null, editedById: null } });
      if (!retried.count && job.status !== "FAILED") throw new ConflictError("Không có trang cần thử lại.");
      await tx.aiKnowledgeDocument.update({ where: { id }, data: { contentText: null, contentHash: null, status: "DRAFT" } });
      await tx.aiKnowledgeIngestion.update({ where: { id: job.id }, data: { status: "QUEUED", errorMessage: null, chunksPrepared: false, indexCursor: 0, nextRunAt: new Date() } });
    } else {
      if (!value.content.trim() && !value.confirmBlank) throw new ValidationError("Nếu trang thực sự trống, đánh dấu đã đối chiếu trang trống với bản gốc.");
      const page = await tx.aiKnowledgePage.findUnique({ where: { ingestionId_pageNumber: { ingestionId: job.id, pageNumber: value.pageNumber } } });
      if (!page || ["QUEUED", "PROCESSING"].includes(page.status)) throw new ConflictError("Trang chưa đọc xong.");
      await tx.aiKnowledgePage.update({ where: { id: page.id }, data: { content: value.content.trim(), status: "DONE",
        errorMessage: null, editedById: userId, editedAt: new Date() } });
      await tx.aiKnowledgeIngestion.update({ where: { id: job.id }, data: { chunksPrepared: false, indexCursor: 0 } });
      await finishExtraction(tx, job);
    }
    await tx.auditLog.create({ data: { userId, action: `ai.knowledge.page_${value.action}`, entityType: "AiKnowledgeDocument", entityId: id,
      detail: JSON.stringify({ pageNumber: value.pageNumber ?? null }) } });
    return { documentId: id };
  }, { timeout: 30_000 });
}
