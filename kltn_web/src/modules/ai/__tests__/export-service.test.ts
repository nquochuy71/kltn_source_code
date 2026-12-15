import * as XLSX from "xlsx";
import PizZip from "pizzip";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findConversation: vi.fn(),
  lockConversation: vi.fn(),
  transaction: vi.fn(),
  createExport: vi.fn(),
  saveFile: vi.fn(),
  deleteFile: vi.fn(),
  audit: vi.fn(),
  findExport: vi.fn(),
  loadFile: vi.fn(),
  getActor: vi.fn(),
  buildAccess: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  prisma: {
    aiConversation: { findFirst: mocks.findConversation, updateMany: mocks.lockConversation },
    aiExportFile: { create: mocks.createExport, findFirst: mocks.findExport },
    $transaction: mocks.transaction,
  },
}));
vi.mock("@/lib/storage", () => ({
  saveFile: mocks.saveFile,
  deleteFile: mocks.deleteFile,
  loadFile: mocks.loadFile,
}));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/lib/actor", () => ({ getActor: mocks.getActor }));
vi.mock("../permissions", async original => ({ ...await original<typeof import("../permissions")>(), buildAiAccessContext: mocks.buildAccess }));

import { createAiExcelExport, createAiExport } from "../export-service";
import { AI_EXPORT_CONTENT_TYPES } from "../export-format";
import { GET as download } from "@/app/api/ai/exports/[id]/route";
import type { AiAccessContext } from "../permissions";

const access: AiAccessContext = {
  userId: "user-1",
  role: "HR",
  permissions: new Set(["hr.attendance"]),
  allowedDomains: new Set(["system", "knowledge", "hr"]),
};

describe("AI Excel export service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.lockConversation.mockResolvedValue({ count: 1 });
    mocks.transaction.mockImplementation((run: (tx: unknown) => Promise<unknown>) => run({
      aiConversation: { updateMany: mocks.lockConversation },
      aiExportFile: { create: mocks.createExport },
      auditLog: { create: mocks.audit },
    }));
    mocks.saveFile.mockResolvedValue({
      storageKey: "ai-exports/user-1/report.xlsx",
      driver: "local",
      size: 512,
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    mocks.createExport.mockImplementation(async ({ data }: { data: { originalName: string; format: string; size: number } }) => ({ id: "export-1", ...data }));
    mocks.audit.mockResolvedValue(undefined);
    mocks.deleteFile.mockResolvedValue(undefined);
    mocks.getActor.mockResolvedValue({ userId: "user-1", role: "HR" });
    mocks.buildAccess.mockResolvedValue(access);
    mocks.loadFile.mockResolvedValue(Buffer.from("file bytes"));
  });

  it("creates a real XLSX file from the latest grounded rows", async () => {
    mocks.findConversation.mockResolvedValue({
      messages: [{
        groundedData: {
          resource: "attendance",
          total: 1,
          rowCount: 1,
          results: [{
            employeeName: "Nguyễn Văn An",
            date: "2026-09-29",
            status: "NEEDS_REVIEW",
            workHours: 6.9,
          }],
        },
      }],
    });

    const result = await createAiExcelExport(
      { format: "xlsx", title: "Chấm công hôm nay" },
      access,
      "conversation-1",
      "request-1",
    );

    expect(result.artifact.downloadUrl).toBe("/api/ai/exports/export-1");
    expect(mocks.saveFile).toHaveBeenCalledOnce();
    const fileBuffer = mocks.saveFile.mock.calls[0]?.[0] as Buffer;
    const workbook = XLSX.read(fileBuffer, { type: "buffer" });
    const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[workbook.SheetNames[0]], {
      header: 1,
    });
    expect(rows[0]).toEqual(["Nhân viên", "Ngày", "Trạng thái", "Số giờ"]);
    expect(rows[1]).toEqual(["Nguyễn Văn An", "29/09/2026", "Cần xem xét", 6.9]);
    expect(mocks.createExport).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        userId: "user-1",
        conversationId: "conversation-1",
        requestId: "request-1",
        resource: "attendance",
      }),
    }));
    expect(mocks.lockConversation).toHaveBeenCalledWith({
      where: { id: "conversation-1", userId: "user-1", deletedAt: null },
      data: { updatedAt: expect.any(Date) },
    });
    expect(mocks.lockConversation.mock.invocationCallOrder[0])
      .toBeLessThan(mocks.createExport.mock.invocationCallOrder[0]!);
  });

  it("rejects export when the conversation has no grounded data", async () => {
    mocks.findConversation.mockResolvedValue({ messages: [{ groundedData: null }] });

    await expect(createAiExcelExport(
      { format: "xlsx" },
      access,
      "conversation-1",
      "request-2",
    )).rejects.toThrow("Chưa có bảng dữ liệu nào");
    expect(mocks.saveFile).not.toHaveBeenCalled();
  });

  it("removes the newly generated file if the chat was deleted before export persistence", async () => {
    mocks.findConversation.mockResolvedValue({ messages: [{ groundedData: {
      resource: "attendance", total: 1, rowCount: 1,
      results: [{ employeeName: "An", date: "2026-09-29", status: "NEEDS_REVIEW", workHours: 6.9 }],
    } }] });
    mocks.lockConversation.mockResolvedValue({ count: 0 });

    await expect(createAiExcelExport({ format: "xlsx" }, access, "conversation-1", "late-export"))
      .rejects.toThrow("Không tìm thấy cuộc hội thoại");
    expect(mocks.createExport).not.toHaveBeenCalled();
    expect(mocks.deleteFile).toHaveBeenCalledWith("ai-exports/user-1/report.xlsx");
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("does not generate a file from an unowned or already deleted conversation", async () => {
    mocks.findConversation.mockResolvedValue(null);
    await expect(createAiExcelExport({ format: "xlsx" }, access, "foreign", "request-3"))
      .rejects.toThrow("Không tìm thấy cuộc hội thoại");
    expect(mocks.findConversation).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "foreign", userId: "user-1", deletedAt: null },
    }));
    expect(mocks.saveFile).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it.each(["pdf", "docx"] as const)("creates a real %s with the Vietnamese table", async format => {
    mocks.findConversation.mockResolvedValue({ messages: [{ groundedData: {
      resource: "attendance", total: 1, rowCount: 1,
      results: [{ employeeName: "Nguyễn Văn An", date: "2026-09-29", workHours: 7.5 }],
    } }] });
    const result = await createAiExport({ format, title: "Báo cáo chấm công" }, access, "conversation-1", "request-formats");
    const buffer = mocks.saveFile.mock.calls[0][0] as Buffer;
    expect(result.artifact.format).toBe(format);
    expect(result.artifact.name).toMatch(new RegExp(`\\.${format}$`));
    expect(mocks.saveFile.mock.calls[0][2].contentType).toBe(AI_EXPORT_CONTENT_TYPES[format]);
    if (format === "pdf") {
      expect(buffer.subarray(0, 4).toString()).toBe("%PDF");
      const { PDFParse } = await import("pdf-parse");
      const parser = new PDFParse({ data: new Uint8Array(buffer) });
      try { expect((await parser.getText()).text).toContain("Nguyễn Văn An"); } finally { await parser.destroy(); }
    } else {
      const xml = new PizZip(buffer).file("word/document.xml")!.asText();
      expect(xml).toContain("Nguyễn Văn An");
      expect(xml).toContain("<w:tbl>");
    }
  });

  it.each(["xlsx", "pdf", "docx"] as const)("exports selected conversation text as %s", async format => {
    mocks.findConversation.mockResolvedValue({ messages: [{ id: "answer-1", domain: "system", content: "# Biên bản họp\nNhân viên Nguyễn Văn An tham dự.\n| Nội dung | Phụ trách |\n| --- | --- |\n| Đối chiếu | An |", groundedData: null }] });
    const result = await createAiExport({ format, source: "conversation", sourceMessageId: "answer-1" }, access, "conversation-1", "text-export");
    expect(result.resource).toBe("document:system");
    expect(result.domain).toBe("system");
    expect(mocks.findConversation.mock.calls[0][0].select.messages.where).toEqual({ role: "ASSISTANT", id: "answer-1" });
    const buffer = mocks.saveFile.mock.calls[0][0] as Buffer;
    if (format === "docx") expect(new PizZip(buffer).file("word/document.xml")!.asText()).toContain("Biên bản họp");
    else if (format === "pdf") expect(buffer.subarray(0, 4).toString()).toBe("%PDF");
    else expect(XLSX.read(buffer, { type: "buffer" }).SheetNames).toContain("Ghi chú");
  });

  it("uses verified data from the current query even when the history contains a different table", async () => {
    mocks.findConversation.mockResolvedValue({ messages: [{ groundedData: null }] });
    await createAiExport({ format: "xlsx" }, access, "conversation-1", "current-turn", { groundedData: {
      resource: "attendance", total: 1, rowCount: 1, results: [{ employeeName: "Current employee", workHours: 7 }],
    } });
    const book = XLSX.read(mocks.saveFile.mock.calls[0][0], { type: "buffer" });
    expect(XLSX.utils.sheet_to_csv(book.Sheets[book.SheetNames[0]])).toContain("Current employee");
  });

  it("rejects invented data payloads and a revoked domain before creating a file", async () => {
    await expect(createAiExport({ format: "xlsx", content: "Invented rows" }, access, "conversation-1", "invalid-data")).rejects.toThrow("không hợp lệ");
    mocks.findConversation.mockResolvedValue({ messages: [{ content: "Private finance report", domain: "finance", groundedData: null }] });
    await expect(createAiExport({ format: "pdf", source: "conversation" }, access, "conversation-1", "revoked-domain")).rejects.toThrow("không có quyền");
    expect(mocks.saveFile).not.toHaveBeenCalled();
  });

  it("creates a newly drafted Word document only for an owned conversation", async () => {
    mocks.findConversation.mockResolvedValue({ messages: [] });
    await createAiExport({ format: "docx", source: "draft", title: "Biên bản", content: "Nội dung được yêu cầu." }, access, "conversation-1", "draft-document");
    const xml = new PizZip(mocks.saveFile.mock.calls[0][0]).file("word/document.xml")!.asText();
    expect(xml).toContain("Nội dung được yêu cầu.");
    expect(mocks.createExport.mock.calls[0][0].data.resource).toBe("document:system");
  });

  it("cleans up the saved file if cancellation arrives before its transaction", async () => {
    mocks.findConversation.mockResolvedValue({ messages: [] });
    const controller = new AbortController();
    mocks.saveFile.mockImplementationOnce(async () => { controller.abort(); return { storageKey: "cancelled-file" }; });
    await expect(createAiExport({ format: "xlsx", source: "draft", content: "Nội dung" }, access, "conversation-1", "cancelled", { signal: controller.signal })).rejects.toThrow("Đã dừng");
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.deleteFile).toHaveBeenCalledWith("cancelled-file");
  });

  it("does not let an export acknowledgement hide the last actual table", async () => {
    mocks.findConversation.mockResolvedValue({ messages: [
      { content: "Đã tạo tệp PDF", groundedData: { exportedDocument: true } },
      { groundedData: { resource: "attendance", total: 1, rowCount: 1, results: [{ employeeName: "An", workHours: 8 }] } },
    ] });
    await createAiExport({ format: "xlsx" }, access, "conversation-1", "again");
    expect(mocks.saveFile).toHaveBeenCalledOnce();
  });

  it("does not persist a broken export when its audit cannot be written", async () => {
    mocks.findConversation.mockResolvedValue({ messages: [] });
    mocks.audit.mockRejectedValueOnce(new Error("audit failed"));
    await expect(createAiExport({ format: "xlsx", source: "draft", content: "Báo cáo" }, access, "conversation-1", "audit-error")).rejects.toThrow("audit failed");
    expect(mocks.deleteFile).toHaveBeenCalledWith("ai-exports/user-1/report.xlsx");
  });

  it.each(["xlsx", "pdf", "docx"] as const)("downloads owned %s files with the correct type", async format => {
    mocks.findExport.mockResolvedValue({ id: "export-1", resource: "attendance", format, contentType: AI_EXPORT_CONTENT_TYPES[format], originalName: `report.${format}`, storageKey: "private-file" });
    const response = await download(new Request("http://localhost/api/ai/exports/export-1"), { params: Promise.resolve({ id: "export-1" }) });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(AI_EXPORT_CONTENT_TYPES[format]);
    expect(response.headers.get("content-disposition")).toContain(`report.${format}`);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.text()).toBe("file bytes");
    expect(mocks.findExport).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "export-1", userId: "user-1", conversation: { deletedAt: null } } }));
  });

  it("checks narrative export domains again when downloading", async () => {
    mocks.findExport.mockResolvedValue({ id: "export-1", resource: "document:finance", format: "pdf", contentType: AI_EXPORT_CONTENT_TYPES.pdf });
    expect((await download(new Request("http://localhost/"), { params: Promise.resolve({ id: "export-1" }) })).status).toBe(403);
    expect(mocks.loadFile).not.toHaveBeenCalled();
  });

  it("rejects foreign/missing exports, invalid formats, and unauthenticated downloads", async () => {
    const request = () => download(new Request("http://localhost/"), { params: Promise.resolve({ id: "export-1" }) });
    mocks.findExport.mockResolvedValue(null);
    expect((await request()).status).toBe(404);
    mocks.findExport.mockResolvedValue({ format: "exe", resource: "document:system" });
    expect((await request()).status).toBe(422);
    mocks.getActor.mockResolvedValue(null);
    expect((await request()).status).toBe(401);
    expect(mocks.loadFile).not.toHaveBeenCalled();
  });

  it("does not describe an aggregate as a truncated list", async () => {
    mocks.findConversation.mockResolvedValue({ messages: [] });
    await createAiExport({ format: "xlsx" }, access, "conversation-1", "aggregate", { groundedData: {
      resource: "attendance", total: 100, rowCount: 0, results: [], aggregate: { operation: "count", value: 100 },
    } });
    const book = XLSX.read(mocks.saveFile.mock.calls[0][0], { type: "buffer" });
    expect(book.SheetNames).toHaveLength(1);
    expect(XLSX.utils.sheet_to_csv(book.Sheets[book.SheetNames[0]])).toContain("100");
  });

  it("accepts empty optional provider fields and avoids duplicate sheet names", async () => {
    mocks.findConversation.mockResolvedValue({ messages: [] });
    await createAiExport({ format: "xlsx", source: "draft", title: "Ghi chú", sourceMessageId: null,
      content: "Nội dung\n| Hạng mục |\n| --- |\n| Kiểm tra |" }, access, "conversation-1", "names");
    const book = XLSX.read(mocks.saveFile.mock.calls[0][0], { type: "buffer" });
    expect(book.SheetNames).toEqual(["Ghi chú", "Ghi chú bổ sung"]);
  });
});

