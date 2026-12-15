import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiKnowledgeStatus, type AiKnowledgeDocument } from "@prisma/client";

const state = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown>>(), sequence: 0,
  manager: vi.fn(), extract: vi.fn(), index: vi.fn(), settings: vi.fn(),
  audit: vi.fn(), lock: vi.fn(), create: vi.fn(), updateMany: vi.fn(), actor: vi.fn(),
  saveSource: vi.fn(), discardSource: vi.fn(), ingestion: vi.fn(), pageCount: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/actor", () => ({ getActor: state.actor }));
vi.mock("../knowledge-management-access", () => ({ requireKnowledgeManager: state.manager }));
vi.mock("../document-extraction", () => ({ extractAiDocument: state.extract }));
vi.mock("../knowledge-source", () => ({ saveKnowledgeSource: state.saveSource, deleteKnowledgeSource: state.discardSource }));
vi.mock("../knowledge-service", () => ({ upsertKnowledgeDocument: state.index }));
vi.mock("../settings", () => ({ getAiProviderSettings: state.settings }));
vi.mock("@/lib/db", () => {
  function match(row: Record<string, unknown>, where: Record<string, unknown> = {}): boolean {
    return Object.entries(where).every(([key, condition]) => {
      if (key === "OR") return (condition as Record<string, unknown>[]).some((item) => match(row, item));
      if (condition && typeof condition === "object" && !(condition instanceof Date)) {
        const filter = condition as { in?: unknown[]; notIn?: unknown[]; not?: unknown };
        return (!filter.in || filter.in.includes(row[key])) && !filter.notIn?.includes(row[key])
          && (!Object.hasOwn(filter, "not") || row[key] !== filter.not);
      }
      return condition instanceof Date ? (row[key] as Date)?.getTime() === condition.getTime() : row[key] === condition;
    });
  }
  const documents = {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => state.rows.get(where.id) ?? null),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
      const row = state.rows.get(where.id); if (!row) throw new Error("missing"); return row;
    }),
    findFirst: vi.fn(async ({ where, orderBy }: { where: Record<string, unknown>; orderBy?: unknown }) => {
      const rows = [...state.rows.values()].filter((row) => match(row, where));
      if (orderBy) rows.sort((a, b) => Number(b.version) - Number(a.version));
      return rows[0] ?? null;
    }),
    findMany: vi.fn(async ({ where, take, skip, select }: { where?: Record<string, unknown>; take?: number; skip?: number; select?: Record<string, unknown> } = {}) =>
      [...state.rows.values()].filter((row) => match(row, where)).slice(skip ?? 0, (skip ?? 0) + (take ?? 999))
        .map((item) => select ? Object.fromEntries(Object.keys(select).map((key) => [key, item[key]])) : item)),
    create: state.create,
    updateMany: state.updateMany,
    deleteMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
      let count = 0;
      for (const [id, row] of state.rows) if (match(row, where) && state.rows.delete(id)) count++;
      return { count };
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const row = state.rows.get(where.id)!; Object.assign(row, data); return row;
    }),
  };
  const prisma = {
    aiKnowledgeDocument: documents, aiKnowledgeIngestion: { findUnique: state.ingestion, update: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })) },
    aiKnowledgePage: { count: state.pageCount }, auditLog: { create: state.audit }, $queryRaw: state.lock,
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) => {
      const snapshot = new Map([...state.rows].map(([id, row]) => [id, { ...row }]));
      try { return await callback(prisma); } catch (error) { state.rows = snapshot; throw error; }
    },
  };
  state.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
    const row = { ...data, id: `new-${++state.sequence}`, updatedAt: new Date(), createdAt: new Date(), _count: { chunks: 0 }, chunks: [] };
    state.rows.set(row.id, row); return row;
  });
  state.updateMany.mockImplementation(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
    let count = 0;
    for (const row of state.rows.values()) if (match(row, where)) { Object.assign(row, data, { updatedAt: new Date() }); count++; }
    return { count };
  });
  return { prisma };
});
import { ForbiddenError } from "@/lib/errors";
import { archiveManagedKnowledge, deleteManagedKnowledge, getManagedKnowledge, hashKnowledgeContent, importManagedKnowledge, knowledgeContentSimilarity, listManagedKnowledge, indexManagedKnowledge, updateManagedKnowledge } from "../knowledge-management";
import { saveManagedKnowledge } from "../knowledge-save";
import { DELETE as deleteRoute, GET as listRoute, POST as importRoute } from "@/app/api/ai/knowledge/route";
import { PATCH as patchRoute } from "@/app/api/ai/knowledge/[id]/route";
import { readKnowledgeJson } from "../knowledge-management-http";

const base = { title: "Hướng dẫn thu phí", contentText: "Nhân viên lập hóa đơn dịch vụ sau khi kiểm tra hợp đồng với khách hàng." };
function row(id: string, overrides: Partial<AiKnowledgeDocument> = {}) {
  const document = { id, title: id, status: AiKnowledgeStatus.DRAFT,
    contentText: base.contentText, contentHash: hashKnowledgeContent(`${id} ${base.contentText}`), fileHash: null,
    sourceUrl: null, description: null,
    seriesId: "series", version: 1, supersedesId: null, updatedAt: new Date(), createdAt: new Date(),
    chunks: [], _count: { chunks: 0 }, ...overrides };
  state.rows.set(id, document); return document;
}
beforeEach(() => {
  vi.clearAllMocks(); state.rows.clear(); state.sequence = 0;
  state.manager.mockResolvedValue({ id: "curator", role: "CEO" });
  state.actor.mockResolvedValue({ userId: "curator", role: "CEO", roles: ["CEO"] });
  vi.stubEnv("CRON_SECRET", "synthetic-cron-secret-only");
  state.saveSource.mockResolvedValue({ storageKey: "ai/knowledge/00000000-0000-4000-8000-000000000000.pdf", storageDriver: "local", sourceHash: "a".repeat(64) });
  state.discardSource.mockResolvedValue(undefined);
  state.ingestion.mockResolvedValue(null);
  state.pageCount.mockResolvedValue(0);
  state.lock.mockImplementation(async (sql: { text: string }) => sql.text.includes("AS sample")
    ? [...state.rows.values()].map((item) => ({ id: item.id, title: item.title, version: item.version, status: item.status, sample: item.contentText ?? "" })) : []);
  state.extract.mockResolvedValue({ text: base.contentText, warnings: [], name: "guide.pdf", size: 50, format: "pdf" });
  state.index.mockResolvedValue({ documentId: "draft", chunkCount: 1 });
  state.settings.mockResolvedValue({ enabledProviders: ["OLLAMA"], ollamaConfigured: true, openAiConfigured: false, geminiConfigured: false });
});

describe("deleting selected knowledge documents", () => {
  const source = { storageKey: "ai/knowledge/00000000-0000-4000-8000-000000000000.pdf", storageDriver: "local" };

  it("deletes only the selected rows and removes stored PDF originals after withdrawing them from search", async () => {
    row("text", { status: "PUBLISHED" });
    const pdf = row("pdf", { status: "PUBLISHED" });
    state.rows.set(pdf.id, { ...pdf, ingestion: source });
    row("keep", { status: "PUBLISHED" });
    state.discardSource.mockImplementationOnce(async () => {
      expect(state.rows.get("pdf")?.status).toBe("ARCHIVED");
      expect(state.rows.has("text")).toBe(false);
    });

    await expect(deleteManagedKnowledge("curator", { ids: ["text", "pdf", "pdf"] })).resolves.toEqual({
      deletedIds: ["text", "pdf"], pendingIds: [],
    });
    expect([...state.rows.keys()]).toEqual(["keep"]);
    expect(state.discardSource).toHaveBeenCalledExactlyOnceWith(source);
    expect(state.audit.mock.calls.filter(([entry]) => entry.data.action === "ai.knowledge.delete")).toHaveLength(2);
  });

  it("keeps a failed PDF cleanup selectable for retry and does not delete a predecessor required by an unselected draft", async () => {
    const pdf = row("pdf", { status: "PUBLISHED" });
    state.rows.set(pdf.id, { ...pdf, ingestion: source });
    row("replacement", { supersedesId: "pdf" });
    await expect(deleteManagedKnowledge("curator", { ids: ["pdf"] })).rejects.toMatchObject({ httpStatus: 409 });
    expect(state.rows.get("pdf")?.status).toBe("PUBLISHED");
    expect(state.discardSource).not.toHaveBeenCalled();

    state.discardSource.mockRejectedValueOnce(new Error("Storage unavailable"));
    await expect(deleteManagedKnowledge("curator", { ids: ["pdf", "replacement"] })).resolves.toEqual({ deletedIds: ["replacement"], pendingIds: ["pdf"] });
    expect(state.rows.get("pdf")).toMatchObject({ status: "ARCHIVED", ingestion: source });
    await expect(deleteManagedKnowledge("curator", { ids: ["pdf"] })).resolves.toEqual({ deletedIds: ["pdf"], pendingIds: [] });
    expect(state.rows.size).toBe(0);
  });

  it("requires the same curator access and rejects an empty selection", async () => {
    row("keep");
    const request = (ids: string[]) => new Request("http://localhost/api/ai/knowledge", {
      method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }),
    });
    expect((await deleteRoute(request([]))).status).toBe(422);
    state.manager.mockRejectedValueOnce(new ForbiddenError());
    expect((await deleteRoute(request(["keep"]))).status).toBe(403);
    expect(state.rows.has("keep")).toBe(true);
  });
});
afterEach(() => vi.unstubAllEnvs());

describe("managed knowledge ingestion without real database or provider calls", () => {
  it("queues a retained PDF source without synchronous OCR or indexing", async () => {
    const imported = await importManagedKnowledge("curator", { title: base.title }, new File(["sample PDF binary"], "guide.pdf"));
    expect(imported.status).toBe("DRAFT"); expect(state.index).not.toHaveBeenCalled();
    const lock = state.lock.mock.calls.find(([sql]) => sql.text.includes("pg_advisory_xact_lock"))![0] as { text: string };
    expect(lock.text).toContain("SELECT 1 AS locked FROM pg_advisory_xact_lock");
    const saved = state.rows.get(imported.documentId)!;
    expect(saved.contentText).toBe(""); expect(saved.fileHash).toMatch(/^[a-f0-9]{64}$/);
    expect(saved.contentHash).toBeNull(); expect(saved.ingestion).toMatchObject({ create: { storageDriver: "local" } });
    expect(state.extract).not.toHaveBeenCalled(); expect(state.saveSource).toHaveBeenCalledOnce();
    expect(saved).not.toHaveProperty("binary"); expect(saved).not.toHaveProperty("storageKey");
    expect(state.audit).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "ai.knowledge.import" }) }));
    expect(JSON.stringify(state.audit.mock.calls)).not.toContain(base.contentText);
  });
  it("hashes normalized whitespace/NFC but does not erase a changed payment amount", () => {
    expect(hashKnowledgeContent("Phí dịch vụ:  15\ntriệu")).toBe(hashKnowledgeContent("Phí dịch vụ: 15 triệu"));
    expect(hashKnowledgeContent("15 triệu")).not.toBe(hashKnowledgeContent("30 triệu"));
    expect(knowledgeContentSimilarity(base.contentText, `${base.contentText} Ghi chú mới.`)).toBeGreaterThan(0.6);
  });
  it("rejects repeated text even when title changes, and repeated binary before parsing", async () => {
    const created = await importManagedKnowledge("curator", base);
    await expect(importManagedKnowledge("curator", { ...base, title: "Tên khác", contentText: base.contentText.replaceAll(" ", "\n") })).rejects.toMatchObject({ httpStatus: 409, duplicate: { id: created.documentId } });
    state.rows.clear();
    await importManagedKnowledge("curator", { title: "file" }, new File(["same file"], "one.pdf"));
    state.extract.mockClear();
    await expect(importManagedKnowledge("curator", { title: "renamed" }, new File(["same file"], "renamed.pdf"))).rejects.toMatchObject({ httpStatus: 409 });
    expect(state.extract).not.toHaveBeenCalled();
  });
  it("retains near duplicates as drafts and returns suggestions without deleting", async () => {
    row("prior", { status: "PUBLISHED" });
    const result = await importManagedKnowledge("curator", { ...base, contentText: `${base.contentText} Hạn thanh toán là 30 ngày.` });
    expect(result.similarDocuments[0].id).toBe("prior"); expect(result.warnings.length).toBeGreaterThan(0);
    expect(state.rows.get("prior")?.status).toBe("PUBLISHED"); expect(state.rows.size).toBe(2);
  });
  it("normalizes unique-constraint races to a safe conflict rather than exposing Prisma errors", async () => {
    state.create.mockRejectedValueOnce({ code: "P2002", message: "raw internal database secret" });
    await expect(importManagedKnowledge("curator", base)).rejects.toMatchObject({ httpStatus: 409, code: "CONFLICT" });
  });
  it("checks live curator rights before parsing files and refuses ambiguous or invalid payloads", async () => {
    state.manager.mockRejectedValueOnce(new ForbiddenError());
    await expect(importManagedKnowledge("blocked", base, new File(["x"], "x.pdf"))).rejects.toMatchObject({ httpStatus: 403 });
    expect(state.extract).not.toHaveBeenCalled();
    await expect(importManagedKnowledge("curator", base, new File(["x"], "x.pdf"))).rejects.toMatchObject({ fieldErrors: { contentText: expect.any(String) } });
    await expect(importManagedKnowledge("curator", { title: "blank", category: "x" })).rejects.toMatchObject({ httpStatus: 422 });
  });
  it("never saves an aborted upload", async () => {
    const controller = new AbortController(); controller.abort();
    await expect(importManagedKnowledge("curator", base, undefined, controller.signal)).rejects.toMatchObject({ code: "AI_CANCELLED" });
    expect(state.rows.size).toBe(0);
  });
  it("rejects editing published/indexing/archived documents and allows retry draft updates", async () => {
    for (const status of ["PUBLISHED", "INDEXING", "ARCHIVED"] as const) {
      row(status, { status }); await expect(updateManagedKnowledge("curator", status, { title: "changed" })).rejects.toMatchObject({ httpStatus: 409 });
    }
    row("failed", { status: "FAILED" });
    expect((await updateManagedKnowledge("curator", "failed", { title: "corrected" })).status).toBe("DRAFT");
  });
  it("returns curator-only paged metadata and detailed text", async () => {
    row("one"); row("two");
    const result = await listManagedKnowledge("curator", { limit: 1 });
    expect(result.documents).toHaveLength(1); expect(result.hasMore).toBe(true);
    expect(result.documents[0]).not.toHaveProperty("contentText");
    expect((await getManagedKnowledge("curator", "one")).document.contentText).toBe(base.contentText);
  });
});
describe("shared knowledge save without document approval", () => {
  it("publishes text on save with common access, no expiry and local indexing", async () => {
    const saved = await saveManagedKnowledge("curator", { title: base.title, description: "Dùng chung", contentText: base.contentText });
    expect(saved.status).toBe("PUBLISHED");
    expect(state.rows.get(saved.documentId)).toMatchObject({ status: "PUBLISHED", indexedAt: expect.any(Date) });
    expect(state.index).toHaveBeenCalledWith(expect.objectContaining({ title: base.title }), expect.anything(), expect.objectContaining({ embeddingProviders: ["LOCAL"] }));
  });
  it("queues automatic PDF indexing atomically with the retained source", async () => {
    const saved = await saveManagedKnowledge("curator", { title: base.title }, { file: new File(["PDF binary"], "document.pdf") });
    expect(saved.status).toBe("DRAFT");
    expect(state.rows.get(saved.documentId)?.ingestion).toMatchObject({ create: { requestedById: "curator", embeddingProviders: ["LOCAL"] } });
    expect(state.extract).not.toHaveBeenCalled(); expect(state.index).not.toHaveBeenCalled();
  });
  it("stores and returns shared documents without obsolete configuration fields", async () => {
    const saved = await saveManagedKnowledge("curator", { title: base.title, contentText: base.contentText });
    const detail = await getManagedKnowledge("curator", saved.documentId);
    for (const removed of ["category", "accessDomain", "requiredPermission", "allowedRoles", "effectiveFrom", "effectiveTo", "reviewedById"]) {
      expect(state.rows.get(saved.documentId)).not.toHaveProperty(removed);
      expect(detail.document).not.toHaveProperty(removed);
    }
  });
  it("keeps the saved ID after indexing fails and retries the same record", async () => {
    state.index.mockRejectedValueOnce(new Error("index unavailable"));
    const saved = await saveManagedKnowledge("curator", { title: base.title, contentText: base.contentText });
    expect(saved).toMatchObject({ status: "FAILED", processingError: expect.any(String) });
    expect(state.rows.size).toBe(1);
    expect((await saveManagedKnowledge("curator", { title: base.title, contentText: base.contentText }, { documentId: saved.documentId })).status).toBe("PUBLISHED");
    expect(state.rows.size).toBe(1);
  });
  it("rejects removed fields rather than accepting hidden access or expiry settings", async () => {
    for (const removed of [{ category: "TAX_POLICY" }, { accessDomain: "hr" }, { effectiveTo: "2027-01-01" }, { allowedRoles: ["CEO"] }]) {
      await expect(saveManagedKnowledge("curator", { title: base.title, contentText: base.contentText, ...removed })).rejects.toMatchObject({ httpStatus: 422 });
    }
    expect(state.create).not.toHaveBeenCalled();
  });
});
describe("knowledge HTTP authorization and bounded payloads", () => {
  function multipart(fields: Record<string, string> = { title: base.title, contentText: base.contentText }) {
    const form = new FormData(); for (const [key, value] of Object.entries(fields)) form.append(key, value);
    return new Request("http://localhost/api/ai/knowledge", { method: "POST", body: form });
  }
  it("rejects unauthenticated and cross-origin mutations before consuming content", async () => {
    state.actor.mockResolvedValueOnce(null);
    expect((await importRoute(multipart())).status).toBe(401);
    const form = new FormData(); form.append("file", new File(["fake"], "demo.pdf"));
    const response = await importRoute(new Request("http://localhost/api/ai/knowledge", { method: "POST", body: form, headers: { origin: "https://attacker.example" } }));
    expect(response.status).toBe(403); expect(state.extract).not.toHaveBeenCalled();
  });
  it("returns field errors as arrays and rejects unknown fields or multiple files", async () => {
    const validation = await importRoute(multipart({ title: "", contentText: base.contentText }));
    expect(validation.status).toBe(422);
    expect((await validation.json()).fieldErrors.title).toEqual(["Nhập tên tài liệu."]);
    expect((await importRoute(multipart({ title: "ok", contentText: base.contentText, status: "PUBLISHED" }))).status).toBe(422);
    const form = new FormData(); form.append("file", new File(["1"], "one.pdf")); form.append("file", new File(["2"], "two.pdf"));
    expect((await importRoute(new Request("http://localhost/api/ai/knowledge", { method: "POST", body: form }))).status).toBe(422);
  });
  it("returns duplicate metadata for authorized curators and validates list filters", async () => {
    expect((await importRoute(multipart())).status).toBe(201);
    const duplicate = await importRoute(multipart()); expect(duplicate.status).toBe(409);
    expect((await duplicate.json()).data.duplicate.id).toBe("new-1");
    expect((await listRoute(new Request("http://localhost/api/ai/knowledge?status=UNKNOWN"))).status).toBe(422);
  });
  it("rejects oversized chunked JSON before saving and does not trust Content-Length", async () => {
    const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(8_065_537)); } });
    const request = new Request("http://localhost/api/ai/knowledge/id", { method: "PATCH", headers: { "content-type": "application/json" }, body, duplex: "half" } as RequestInit);
    expect((await patchRoute(request, { params: Promise.resolve({ id: "one" }) })).status).toBe(413);
    expect(state.updateMany).not.toHaveBeenCalled();
  });
  it("cancels stalled JSON reads and rejects non-JSON bodies", async () => {
    const abort = new AbortController();
    const request = new Request("http://localhost/api/ai/knowledge/id", { method: "PATCH", headers: { "content-type": "application/json" }, body: new ReadableStream(), signal: abort.signal, duplex: "half" } as RequestInit);
    const pending = readKnowledgeJson(request); abort.abort();
    await expect(pending).rejects.toMatchObject({ httpStatus: 499 });
    await expect(readKnowledgeJson(new Request("http://localhost", { method: "POST", body: "raw" }))).rejects.toMatchObject({ httpStatus: 422 });
  });
});
describe("publication isolation and atomic document revision lifecycle", () => {
  it("refuses publication until every PDF page is done, then queues indexing without a provider call", async () => {
    row("pdf", { contentText: "[Trang 1]\nNội dung đã kiểm tra." });
    state.ingestion.mockResolvedValue({ id: "job", status: "REVIEW", totalPages: 1 });
    await expect(indexManagedKnowledge("curator", "pdf")).rejects.toMatchObject({ httpStatus: 409 });
    expect(state.rows.get("pdf")?.status).toBe("DRAFT");
    state.ingestion.mockResolvedValue({ id: "job", status: "READY", totalPages: 1, chunksPrepared: false });
    state.pageCount.mockResolvedValue(1);
    expect((await indexManagedKnowledge("curator", "pdf")).status).toBe("INDEXING");
    expect(state.index).not.toHaveBeenCalled();
  });
  it("keeps the old published revision visible throughout indexing and swaps only after completion", async () => {
    row("old", { status: "PUBLISHED", contentText: "Hạn thanh toán: 15 ngày." });
    row("new", { version: 2, supersedesId: "old", contentText: "Hạn thanh toán: 30 ngày." });
    state.index.mockImplementationOnce(async (_input, _db, options) => {
      expect(state.rows.get("old")?.status).toBe("PUBLISHED");
      expect(state.rows.get("new")?.status).toBe("INDEXING");
      expect(options).toMatchObject({ embeddingProviders: ["LOCAL"], requireStatus: "INDEXING", signal: expect.any(AbortSignal) });
    });
    expect((await indexManagedKnowledge("curator", "new")).status).toBe("PUBLISHED");
    expect(state.rows.get("old")?.status).toBe("ARCHIVED"); expect(state.rows.get("new")?.indexedAt).toBeInstanceOf(Date);
  });
  it("defaults to local indexing with no implicit cloud selection", async () => {
    row("draft"); await indexManagedKnowledge("curator", "draft");
    expect(state.index.mock.calls[0][2].embeddingProviders).toEqual(["LOCAL"]);
  });
  it("failed or cancelled indexing retains the published predecessor", async () => {
    row("old", { status: "PUBLISHED" }); row("new", { version: 2, supersedesId: "old" });
    state.index.mockRejectedValueOnce(new Error("upstream unavailable"));
    await expect(indexManagedKnowledge("curator", "new")).rejects.toMatchObject({ code: "AI_KNOWLEDGE_INDEX_FAILED" });
    expect(state.rows.get("new")?.status).toBe("FAILED"); expect(state.rows.get("old")?.status).toBe("PUBLISHED");
    const controller = new AbortController();
    state.index.mockImplementationOnce(async () => controller.abort());
    await expect(indexManagedKnowledge("curator", "new", controller.signal)).rejects.toMatchObject({ code: "AI_CANCELLED" });
    expect(state.rows.get("new")?.status).toBe("FAILED"); expect(state.rows.get("old")?.status).toBe("PUBLISHED");
  });
  it("does not publish a late result after curator revocation or archive", async () => {
    row("draft"); state.index.mockImplementationOnce(async () => { state.rows.get("draft")!.status = "ARCHIVED"; });
    await expect(indexManagedKnowledge("curator", "draft")).rejects.toMatchObject({ httpStatus: 409 });
    expect(state.rows.get("draft")?.status).toBe("ARCHIVED");
    row("revoked"); state.index.mockImplementationOnce(async () => state.manager.mockRejectedValue(new ForbiddenError()));
    await expect(indexManagedKnowledge("curator", "revoked")).rejects.toMatchObject({ httpStatus: 403 });
    expect(state.rows.get("revoked")?.status).toBe("FAILED");
  });
  it("does not overwrite a newer published successor", async () => {
    row("old", { status: "ARCHIVED" }); row("newer", { version: 3, status: "PUBLISHED" }); row("draft", { supersedesId: "old", version: 2 });
    await expect(indexManagedKnowledge("curator", "draft")).rejects.toMatchObject({ httpStatus: 409 });
    expect(state.rows.get("newer")?.status).toBe("PUBLISHED"); expect(state.rows.get("draft")?.status).toBe("FAILED");
  });
  it("archives rather than destroys content and is not reverted by a late indexing failure", async () => {
    row("draft", { status: "INDEXING" });
    await archiveManagedKnowledge("curator", "draft");
    expect(state.rows.get("draft")).toMatchObject({ status: "ARCHIVED", contentText: base.contentText });
  });
});
