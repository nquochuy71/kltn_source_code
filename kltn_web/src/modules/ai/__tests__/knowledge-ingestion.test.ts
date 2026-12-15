import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors";

const mocks = vi.hoisted(() => ({
  manager: vi.fn(), load: vi.fn(), parse: vi.fn(), index: vi.fn(), embed: vi.fn(),
  owned: true, claimed: false,
  job: {} as Record<string, unknown>, document: {} as Record<string, unknown>,
  pages: [] as Array<Record<string, unknown>>,
  sourceUpdate: vi.fn(), audit: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("../knowledge-management-access", () => ({ requireKnowledgeManager: mocks.manager }));
vi.mock("../knowledge-source", () => ({ loadKnowledgeSource: mocks.load }));
vi.mock("../document-worker", () => ({ runKnowledgePdfWorker: mocks.parse }));
vi.mock("../knowledge-service", () => ({ upsertKnowledgeDocument: mocks.index, backfillKnowledgeEmbeddings: mocks.embed }));
vi.mock("@/lib/db", () => {
  const pageMatches = (page: Record<string, unknown>, where: { status?: string | { in?: string[]; not?: string }; attempts?: { lt?: number; gte?: number }; pageNumber?: number }) => {
    const status = where.status;
    return (typeof status === "string" ? page.status === status : !status?.in || status.in.includes(String(page.status)))
      && (!where.pageNumber || page.pageNumber === where.pageNumber)
      && (where.attempts?.lt === undefined || Number(page.attempts) < where.attempts.lt)
      && (where.attempts?.gte === undefined || Number(page.attempts) >= where.attempts.gte);
  };
  const database = {
    $queryRaw: vi.fn(async () => {
      if (mocks.claimed) return [];
      mocks.claimed = true; return [{ id: "job" }];
    }),
    aiKnowledgeIngestion: {
      findUniqueOrThrow: vi.fn(async () => ({ ...mocks.job })),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { Object.assign(mocks.job, data); return { ...mocks.job }; }),
      updateMany: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        if (!mocks.owned) return { count: 0 };
        Object.assign(mocks.job, data); return { count: 1 };
      }),
    },
    aiKnowledgePage: {
      createMany: vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => {
        mocks.pages = data.map((page) => ({ id: `p${page.pageNumber}`, ...page, status: "QUEUED", attempts: 0, content: "", warnings: [] }));
      }),
      findFirst: vi.fn(async ({ where }: { where: { status?: string; pageNumber?: number } }) => {
        const found = mocks.pages.find((page) => pageMatches(page, where)); return found ? { ...found } : null;
      }),
      findUnique: vi.fn(async ({ where }: { where: { ingestionId_pageNumber: { pageNumber: number } } }) => mocks.pages.find((page) => page.pageNumber === where.ingestionId_pageNumber.pageNumber)),
      findMany: vi.fn(async () => mocks.pages.map((page) => ({ ...page }))),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const page = mocks.pages.find((item) => item.id === where.id)!;
        const { attempts, ...rest } = data;
        Object.assign(page, rest);
        if (attempts) page.attempts = Number(page.attempts) + 1;
        return { ...page };
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Parameters<typeof pageMatches>[1]; data: Record<string, unknown> }) => {
        let count = 0;
        for (const page of mocks.pages) if (pageMatches(page, where)) { Object.assign(page, data); count++; }
        return { count };
      }),
    },
    aiKnowledgeDocument: {
      findUniqueOrThrow: vi.fn(async () => mocks.document), findFirst: vi.fn(async () => null),
      update: mocks.sourceUpdate,
      updateMany: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { Object.assign(mocks.document, data); return { count: 1 }; }),
    },
    aiKnowledgeChunk: { findMany: vi.fn(async () => [{ id: "chunk3", chunkIndex: 2 }]), count: vi.fn(async () => 1) },
    auditLog: { create: mocks.audit },
    $transaction: async <T>(work: (tx: unknown) => Promise<T>): Promise<T> => work(database),
  };
  return { prisma: database };
});

import { actOnKnowledgePage, getKnowledgePage, processKnowledgeIngestions } from "../knowledge-ingestion";

beforeEach(() => {
  vi.clearAllMocks(); mocks.owned = true; mocks.claimed = false;
  mocks.job = { id: "job", documentId: "pdf", status: "PROCESSING", totalPages: 5,
    leaseToken: "lease", leaseUntil: new Date(Date.now() + 180_000), indexCursor: 0, requestedById: "curator" };
  mocks.document = { id: "pdf", status: "DRAFT", sourceFileName: "long.pdf" };
  mocks.pages = Array.from({ length: 5 }, (_, i) => ({ id: `p${i + 1}`, ingestionId: "job", pageNumber: i + 1, status: "QUEUED", attempts: 0, content: "", warnings: [] }));
  mocks.manager.mockResolvedValue({ id: "curator" }); mocks.load.mockResolvedValue(Buffer.from("synthetic PDF"));
  mocks.parse.mockImplementation(async (_bytes, _name, pageNumber) => ({ totalPages: 5, pageNumber,
    text: `Nội dung đầy đủ trang ${pageNumber}.`, method: "TEXT", warnings: [], needsReview: false }));
  mocks.sourceUpdate.mockImplementation(async ({ data }) => { Object.assign(mocks.document, data); return mocks.document; });
});

describe("durable knowledge-only PDF processing (mock DB, no external calls)", () => {
  it("automatically queues indexing once every page of a saved PDF is readable", async () => {
    Object.assign(mocks.job, { requestedById: "curator", embeddingProviders: ["LOCAL"] });
    mocks.pages.forEach((page) => Object.assign(page, { status: "DONE", content: `Nội dung trang ${page.pageNumber}` }));
    await processKnowledgeIngestions();
    expect(mocks.document.status).toBe("INDEXING");
    expect(mocks.job).toMatchObject({ status: "INDEXING", indexCursor: 0, chunksPrepared: false });
    expect(mocks.manager).toHaveBeenCalledWith("curator");
    expect(mocks.parse).not.toHaveBeenCalled();
  });
  it("does not make an automatically saved PDF searchable when one page is unreadable", async () => {
    Object.assign(mocks.job, { requestedById: "curator", embeddingProviders: ["LOCAL"] });
    mocks.pages.forEach((page) => Object.assign(page, { status: "DONE", content: "Nội dung" }));
    mocks.pages[2].status = "REVIEW";
    await processKnowledgeIngestions();
    expect(mocks.job.status).toBe("REVIEW"); expect(mocks.document.status).toBe("DRAFT");
    await actOnKnowledgePage("curator", "pdf", { action: "review", pageNumber: 3, content: "Nội dung đã sửa" });
    expect(mocks.job.status).toBe("INDEXING"); expect(mocks.document.status).toBe("INDEXING");
  });
  it("isolates a page error and still saves the following pages without publishing partial text", async () => {
    mocks.parse.mockImplementation(async (_bytes, _name, pageNumber) => {
      if (pageNumber === 2) throw new AppError("DOCUMENT_TIMEOUT", "Trang bị timeout", 408);
      return { totalPages: 5, pageNumber, text: `Trang ${pageNumber}`, method: "TEXT", warnings: [], needsReview: false };
    });
    await processKnowledgeIngestions();
    expect(mocks.pages.map((page) => page.status)).toEqual(["DONE", "FAILED", "DONE", "DONE", "QUEUED"]);
    expect(mocks.sourceUpdate).not.toHaveBeenCalled(); expect(mocks.index).not.toHaveBeenCalled();
  });
  it("resumes an interrupted page but never re-reads completed or failed pages", async () => {
    mocks.pages[0] = { ...mocks.pages[0], status: "DONE", content: "Trang 1" };
    mocks.pages[1].status = "FAILED";
    mocks.pages[2] = { ...mocks.pages[2], status: "PROCESSING", attempts: 1 };
    await processKnowledgeIngestions();
    expect(mocks.parse.mock.calls.map((call) => call[2])).toEqual([3, 4, 5]);
    expect(mocks.job.status).toBe("REVIEW"); expect(mocks.sourceUpdate).not.toHaveBeenCalled();
  });
  it("rejects writes when the lease was lost", async () => {
    mocks.owned = false;
    await processKnowledgeIngestions();
    expect(mocks.parse).not.toHaveBeenCalled(); expect(mocks.sourceUpdate).not.toHaveBeenCalled();
  });
  it("retries failed/review pages only and preserves the previously extracted page content", async () => {
    mocks.job.status = "REVIEW";
    mocks.pages[0] = { ...mocks.pages[0], status: "DONE", content: "Dữ liệu đã đọc" };
    mocks.pages[1].status = "FAILED"; mocks.pages[2].status = "REVIEW";
    await actOnKnowledgePage("curator", "pdf", { action: "retry" });
    expect(mocks.pages[0]).toMatchObject({ status: "DONE", content: "Dữ liệu đã đọc" });
    expect(mocks.pages[1].status).toBe("QUEUED"); expect(mocks.pages[2].status).toBe("QUEUED");
    expect(mocks.job.status).toBe("QUEUED");
  });
  it("requires explicit confirmation for a blank page; reconstructs every page in original order", async () => {
    mocks.job.status = "REVIEW";
    mocks.pages.forEach((page) => Object.assign(page, { status: "DONE", content: `Điều ${page.pageNumber}. Nội dung trang.` }));
    mocks.pages[1].status = "REVIEW";
    await expect(actOnKnowledgePage("curator", "pdf", { action: "review", pageNumber: 2, content: "" })).rejects.toMatchObject({ httpStatus: 422 });
    await actOnKnowledgePage("curator", "pdf", { action: "review", pageNumber: 2, content: "", confirmBlank: true });
    expect(mocks.job.status).toBe("INDEXING");
    const saved = String(mocks.document.contentText);
    for (let i = 1; i <= 5; i++) expect(saved).toContain(`[Trang ${i}]`);
    expect(saved.indexOf("[Trang 2]")).toBeLessThan(saved.indexOf("[Trang 3]"));
    expect(mocks.pages[1].editedById).toBe("curator");
  });
  it("does not finalize a document with a missing source page", async () => {
    mocks.job.status = "REVIEW"; mocks.pages = mocks.pages.slice(0, 4);
    mocks.pages.forEach((page) => Object.assign(page, { status: "DONE", content: "Nội dung" }));
    await expect(actOnKnowledgePage("curator", "pdf", { action: "review", pageNumber: 1, content: "Nội dung" })).rejects.toMatchObject({ httpStatus: 409 });
    expect(mocks.sourceUpdate).not.toHaveBeenCalled();
  });
  it("keeps the embedding cursor after a provider failure and does not re-run OCR", async () => {
    Object.assign(mocks.job, { status: "INDEXING", chunksPrepared: true, indexCursor: 2, requestedById: "curator", embeddingProviders: ["LOCAL"] });
    mocks.document.status = "INDEXING";
    mocks.embed.mockRejectedValueOnce(new Error("provider unavailable"));
    await processKnowledgeIngestions();
    expect(mocks.job).toMatchObject({ status: "READY", indexCursor: 2 });
    expect(mocks.document.status).toBe("FAILED"); expect(mocks.parse).not.toHaveBeenCalled();
  });
  it("checks manager rights before returning page text or accepting edits", async () => {
    mocks.manager.mockRejectedValue(new AppError("FORBIDDEN", "Không có quyền", 403));
    await expect(getKnowledgePage("blocked", "pdf", 1)).rejects.toMatchObject({ httpStatus: 403 });
    await expect(actOnKnowledgePage("blocked", "pdf", { action: "retry" })).rejects.toMatchObject({ httpStatus: 403 });
    expect(mocks.sourceUpdate).not.toHaveBeenCalled();
  });
});
