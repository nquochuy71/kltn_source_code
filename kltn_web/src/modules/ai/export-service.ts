import "server-only";

import { z } from "zod";
import { assertResourcePermission } from "@/lib/access-policy";
import { prisma } from "@/lib/db";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { deleteFile, saveFile } from "@/lib/storage";
import { buildGroundedExportTable } from "./grounded-response";
import { assertAiDomainAccess, type AiAccessContext } from "./permissions";
import { getAiReadResourceDefinition } from "./resource-registry";
import { AiDomainSchema, AiSourceSchema, type AiArtifact, type AiDomain } from "./schema";
import { AiExportFormatSchema, AI_EXPORT_CONTENT_TYPES } from "./export-format";
import { renderAiExport, reportTextBlocks, type ExportDocument } from "./export-renderer";
import { throwIfAiCancelled } from "./cancellation";
import { refreshReferencedData } from "./conversation-context";
import { refreshKnowledgeHistory } from "./knowledge-context";
import { ATTENDANCE_EXPORT_ROW_LIMIT } from "./attendance-request-filters";

export const AiExportRequestSchema = z.object({
  format: AiExportFormatSchema,
  title: z.preprocess(value => value === null || value === "" ? undefined : value, z.string().trim().min(1).max(80).optional()),
  source: z.preprocess(value => value === null || value === "" ? undefined : value, z.enum(["data", "conversation", "draft"]).default("data")),
  sourceMessageId: z.preprocess(value => value === null || value === "" ? undefined : value, z.string().trim().min(1).max(100).optional()),
  content: z.preprocess(value => value === null || value === "" ? undefined : value, z.string().trim().min(1).max(60_000).optional()),
}).strict().superRefine((input, ctx) => {
  if (input.source === "draft" && !input.content) ctx.addIssue({ code: "custom", message: "Thiếu nội dung văn bản cần tạo." });
  if (input.source !== "draft" && input.content) ctx.addIssue({ code: "custom", message: "Không nhận dữ liệu báo cáo do model tự đặt." });
});

export type AiExportContext = { groundedData?: unknown; domain?: AiDomain; signal?: AbortSignal };

type AiExportResult = {
  artifact: AiArtifact;
  domain: AiDomain;
  resource: string;
};

function sanitizeFileStem(value: string): string {
  const normalized = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return normalized.slice(0, 60) || "bao-cao-ai";
}

async function getSourceMessage(userId: string, conversationId: string, source: "data" | "conversation" | "draft", sourceMessageId?: string) {
  const conversation = await prisma.aiConversation.findFirst({
    where: { id: conversationId, userId, deletedAt: null },
    select: {
      messages: {
        where: { role: "ASSISTANT", ...(sourceMessageId ? { id: sourceMessageId } : {}) },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: { id: true, content: true, domain: true, status: true, groundedData: true, sources: true },
      },
    },
  });
  if (!conversation) throw new NotFoundError("Không tìm thấy cuộc hội thoại.");

  return conversation.messages.find(message => source === "data" ? message.groundedData != null && typeof message.groundedData === "object" && "resource" in message.groundedData : Boolean(message.content) && message.status !== "rejected"
    && !(message.groundedData && typeof message.groundedData === "object" && "exportedDocument" in message.groundedData));
}

export async function createAiExport(
  rawInput: unknown,
  access: AiAccessContext,
  conversationId: string,
  requestId: string,
  context: AiExportContext = {},
): Promise<AiExportResult> {
  const parsed = AiExportRequestSchema.safeParse(rawInput);
  if (!parsed.success) throw new ValidationError("Yêu cầu xuất tệp không hợp lệ. Chọn Excel, PDF hoặc Word và nội dung cần xuất.");
  if (!conversationId || !requestId) {
    throw new ValidationError("Thiếu ngữ cảnh hội thoại để xuất tệp.");
  }

  throwIfAiCancelled(context.signal);
  const source = await getSourceMessage(access.userId, conversationId, parsed.data.source, parsed.data.sourceMessageId);
  if (parsed.data.source === "conversation" && source && !context.groundedData) {
    const sources = AiSourceSchema.array().safeParse(source.sources);
    const visible = await refreshKnowledgeHistory([{ id: source.id, role: "assistant", content: source.content, domain: source.domain,
      sources: sources.success ? sources.data : [], groundedData: source.groundedData }], access);
    if (!visible.length) throw new ForbiddenError("Bạn không còn quyền đọc nguồn nội dung được chọn để xuất tệp.");
  }
  let groundedData = context.groundedData ?? source?.groundedData;
  if (parsed.data.source !== "draft" && !context.groundedData && source?.id && groundedData && typeof groundedData === "object" && "queryPlan" in groundedData) {
    const refreshed = await refreshReferencedData(source.id, [{ id: source.id, role: "assistant", content: source.content, groundedData }], access);
    groundedData = refreshed.data;
  }
  let resource: string;
  let domain: AiDomain;
  let document: ExportDocument;
  if (parsed.data.source === "data" || (parsed.data.source === "conversation" && groundedData && buildGroundedExportTable(groundedData))) {
    if (!groundedData) throw new ValidationError("Chưa có bảng dữ liệu nào trong cuộc hội thoại để xuất tệp.");
    const table = buildGroundedExportTable(groundedData);
    if (!table || !table.rows.length) throw new ValidationError("Bảng dữ liệu được chọn không có dòng nào để xuất tệp.");
    const definition = getAiReadResourceDefinition(table.resource);
    if (!definition) throw new ValidationError("Loại dữ liệu này chưa hỗ trợ xuất tệp.");
    assertAiDomainAccess(access, definition.domain);
    assertResourcePermission(access, definition.policyResource, "read");
    resource = table.resource;
    domain = definition.domain;
    document = { title: parsed.data.title ?? `Báo cáo ${table.title}`, blocks: [{ kind: "table", headers: table.headers, rows: table.rows }] };
    const payload = groundedData as Record<string, unknown>;
    const total = payload.total;
    if (table.resource === "attendance" && table.rows.length === ATTENDANCE_EXPORT_ROW_LIMIT && typeof total === "number" && total > table.rows.length) {
      throw new ValidationError("Báo cáo chấm công có quá nhiều dòng. Hãy thu hẹp khoảng ngày hoặc phòng ban rồi xuất lại.");
    }
    if (!payload.aggregate && !payload.breakdown && typeof total === "number" && total > table.rows.length) document.blocks.push({ kind: "paragraph", text: `Báo cáo gồm ${table.rows.length}/${total} dòng theo giới hạn của truy vấn nguồn.` });
  } else {
    const content = parsed.data.source === "draft" ? parsed.data.content : source?.content;
    if (!content) throw new ValidationError("Chưa có nội dung nào để xuất. Hãy chỉ rõ văn bản hoặc câu trả lời cần tạo tệp.");
    const selectedDomain = AiDomainSchema.safeParse(parsed.data.source === "draft" ? context.domain ?? "system" : source?.domain ?? "system");
    if (!selectedDomain.success || selectedDomain.data === "out_of_scope") throw new ValidationError("Nội dung được chọn không thuộc phạm vi xuất tài liệu.");
    domain = selectedDomain.data;
    assertAiDomainAccess(access, domain);
    resource = `document:${domain}`;
    document = { title: parsed.data.title ?? "Báo cáo hội thoại", blocks: reportTextBlocks(content) };
  }
  if (!document.blocks.length) throw new ValidationError("Nội dung xuất tệp đang trống.");
  const cells = document.blocks.reduce((sum, block) => sum + (block.kind === "table" ? block.headers.join("").length + block.rows.reduce((count, row) => count + row.reduce<number>((size, value) => size + String(value).length + 1, 0), 0) : block.text.length), 0);
  if (cells > 200_000) throw new ValidationError("Báo cáo quá lớn. Vui lòng thu hẹp khoảng thời gian hoặc bộ lọc.");
  throwIfAiCancelled(context.signal);
  const displayTitle = document.title;
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const originalName = `${sanitizeFileStem(displayTitle)}-${timestamp}.${parsed.data.format}`;
  const buffer = await renderAiExport(parsed.data.format, document);
  throwIfAiCancelled(context.signal);
  if (buffer.length > 20 * 1024 * 1024) throw new ValidationError("Tệp vượt quá 20 MB. Vui lòng thu hẹp báo cáo.");
  const contentType = AI_EXPORT_CONTENT_TYPES[parsed.data.format];
  const saved = await saveFile(buffer, originalName, {
    folder: `ai-exports/${access.userId}`,
    contentType,
  });

  try {
    throwIfAiCancelled(context.signal);
    const exported = await prisma.$transaction(async (tx) => {
      // Serialize with history append/delete before persisting the export.
      // The chat may have been deleted while the file was being generated.
      const active = await tx.aiConversation.updateMany({
        where: { id: conversationId, userId: access.userId, deletedAt: null },
        data: { updatedAt: new Date() },
      });
      if (active.count !== 1) throw new NotFoundError("Không tìm thấy cuộc hội thoại.");
      const entry = await tx.aiExportFile.create({
        data: {
          userId: access.userId,
          conversationId,
          requestId,
          resource,
          format: parsed.data.format,
          originalName,
          storageKey: saved.storageKey,
          contentType,
          size: buffer.length,
        },
        select: { id: true, originalName: true, format: true, size: true },
      });
      await tx.auditLog.create({ data: {
        userId: access.userId, action: "ai.export.create", entityType: "AiExportFile", entityId: entry.id,
        detail: JSON.stringify({ resource, format: parsed.data.format, requestId, source: parsed.data.source }),
      } });
      return entry;
    });

    return {
      artifact: {
        id: exported.id,
        name: exported.originalName,
        format: parsed.data.format,
        size: exported.size,
        downloadUrl: `/api/ai/exports/${exported.id}`,
      },
      domain,
      resource,
    };
  } catch (error) {
    await deleteFile(saved.storageKey).catch(() => undefined);
    throw error;
  }
}

// Kept for callers of the original Excel-only service.
export const createAiExcelExport = createAiExport;

