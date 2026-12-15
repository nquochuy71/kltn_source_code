import { z } from "zod";
import { AppError, toUserMessage, ValidationError } from "@/lib/errors";
import { getDashboardForManagement } from "@/modules/dashboard/dashboard-service";
import type { AiDomain } from "../schema";
import type { AiAccessContext } from "../permissions";
import { executeReadQueryPlan, getQueryPlanDomain } from "../query-plan";
import { prepareAiMutation } from "../mutations";
import { databaseKnowledgeRetriever } from "../retrieval";
import { AI_STATIC_TOOL_POLICIES, isStaticToolAllowed } from "./tool-declarations";
import { getEmbeddingProviderForChatProvider } from "../embedding";
import type { AiProviderName } from "../provider-catalog";
import { createAiExport, type AiExportContext } from "../export-service";
import { exportSuccessMessage } from "../export-format";
import type { AiArtifact } from "../schema";
import { expandKnowledgeEvidence } from "../knowledge-context";

/**
 * Kết quả trả về từ một function call — dạng JSON thô cho LLM tự tổng hợp.
 */
export type FunctionCallResult = {
  toolName: string;
  data: unknown;
  domain: AiDomain;
  artifacts?: AiArtifact[];
  repairable?: boolean;
};

// ─── Tool Executors ──────────────────────────────────────────────────

const KnowledgeSearchArgsSchema = z.object({
  query: z.string().trim().min(1).max(2000),
  documentIds: z.array(z.string().trim().min(1).max(100)).max(20).nullish().transform((value) => value ?? undefined),
}).strict();

async function executeSearchKnowledge(
  args: Record<string, unknown>,
  access: AiAccessContext,
  chatProvider?: AiProviderName,
): Promise<unknown> {
  const parsed = KnowledgeSearchArgsSchema.safeParse(args);
  if (!parsed.success) {
    return { error: "Tham số tra cứu tài liệu chưa hợp lệ. Hãy dùng query và documentIds đúng cấu trúc, không tự tạo ID." };
  }
  const { query, documentIds } = parsed.data;

  const chunks = await databaseKnowledgeRetriever.search({
    query,
    documentIds,
    access,
    limit: 5,
    embeddingProvider: getEmbeddingProviderForChatProvider(chatProvider),
  });
  const evidence = await expandKnowledgeEvidence(chunks, access);

  return {
    documents: evidence.documents,
    results: evidence.chunks.map((chunk) => ({
      ...chunk.source,
      content: chunk.content,
      relevanceScore: chunk.score,
      ...("contextOnly" in chunk ? { contextOnly: chunk.contextOnly } : {}),
      ...("precedingHeading" in chunk ? { precedingHeading: chunk.precedingHeading } : {}),
    })),
    ...(evidence.chunks.length === 0
      ? { message: "Không tìm thấy tài liệu nội bộ đủ liên quan trong phạm vi được phép." }
      : {}),
  };
}

// ─── Main Dispatcher ─────────────────────────────────────────────────

async function executeManageDynamicDashboard(
  args: Record<string, unknown>,
  access: AiAccessContext,
  conversationId: string,
): Promise<unknown> {
  const action = typeof args.action === "string" ? args.action : "";
  const targetDashboard = typeof args.targetDashboard === "string" ? args.targetDashboard.trim() : "";
  if (action === "read") {
    if (!targetDashboard) {
      return { success: false, error: "Cần ID hoặc slug Dashboard để đọc cấu hình." };
    }
    return getDashboardForManagement(targetDashboard, access);
  }
  if (action !== "create" && action !== "update") {
    return { success: false, error: "Action Dashboard chỉ nhận read, create hoặc update." };
  }
  for (const key of ["widgets", "filters"] as const) {
    if (args[key] != null && !Array.isArray(args[key])) throw new ValidationError(`${key} phải là một mảng JSON hợp lệ.`);
  }
  const title = typeof args.title === "string" ? args.title.trim() : "";
  const description = typeof args.description === "string" ? args.description.trim() : args.description;
  const domain = typeof args.domain === "string" ? args.domain.trim() : "";
  if (action === "create" && (!title || !domain || !Array.isArray(args.widgets))) {
    return { success: false, error: "Dashboard mới cần đủ title, domain và widgets." };
  }
  if (action === "update" && !targetDashboard) {
    return { success: false, error: "Cần ID hoặc slug Dashboard khi cập nhật." };
  }
  return prepareAiMutation({
    resource: "dashboard",
    action,
    targetId: targetDashboard || undefined,
    title: title || undefined,
    description,
    domain: domain || undefined,
    widgets: Array.isArray(args.widgets) ? args.widgets : undefined,
    filters: Array.isArray(args.filters) ? args.filters : undefined,
  }, access, conversationId);
}

const TOOL_EXECUTORS: Record<
  string,
  (
    args: Record<string, unknown>,
    access: AiAccessContext,
    conversationId: string,
    chatProvider?: AiProviderName,
  ) => Promise<unknown>
> = {
  query_records: (args, access) => executeReadQueryPlan(args, access),
  manage_dynamic_dashboard: (args, access, conversationId) =>
    executeManageDynamicDashboard(args, access, conversationId),
  search_knowledge: (args, access, _conversationId, chatProvider) =>
    executeSearchKnowledge(args, access, chatProvider),
};

/**
 * Thực thi các công cụ được khai báo sẵn; tên ngoài danh sách bị từ chối.
 */
export async function executeFunctionCall(
  toolName: string,
  args: Record<string, unknown>,
  access: AiAccessContext,
  conversationId = "",
  chatProvider?: AiProviderName,
  requestId = "",
  exportContext?: AiExportContext,
): Promise<FunctionCallResult> {
  const executor = Object.hasOwn(TOOL_EXECUTORS, toolName) ? TOOL_EXECUTORS[toolName] : undefined;
  const isExportTool = toolName === "export_report";
  if (!executor && !isExportTool) {
    return {
      toolName,
      data: { error: `Tool "${toolName}" không tồn tại trong hệ thống.` },
      domain: "system",
    };
  }

  const requiredDomain = toolName === "query_records"
    ? getQueryPlanDomain(args.resource)
    : (AI_STATIC_TOOL_POLICIES[toolName]?.domain ?? "system");
  if (!isStaticToolAllowed(toolName, access)) {
    return {
      toolName,
      data: { error: "Bạn không có quyền thực hiện thao tác này hoặc truy cập phạm vi dữ liệu này." },
      domain: requiredDomain,
      ...(toolName === "manage_dynamic_dashboard" ? { repairable: false } : {}),
    };
  }

  let data: unknown;
  try {
    if (isExportTool) {
      const exported = await createAiExport(args, access, conversationId, requestId, exportContext);
      return {
        toolName,
        domain: exported.domain,
        artifacts: [exported.artifact],
        data: {
          success: true,
          resource: exported.resource,
          artifact: exported.artifact,
          message: exportSuccessMessage([exported.artifact.format]),
        },
      };
    }
    const dashboardMutation = toolName === "manage_dynamic_dashboard" && args.action !== "read";
    if (!conversationId && dashboardMutation) {
      throw new Error("Thiếu ngữ cảnh hội thoại để tạo yêu cầu xác nhận.");
    }
    if (!executor) throw new Error(`Tool "${toolName}" không tồn tại trong hệ thống.`);
    data = await executor(args, access, conversationId, chatProvider);
  } catch (error) {
    data = { error: toUserMessage(error) };
    if (toolName === "manage_dynamic_dashboard") {
      return {
        toolName, domain: requiredDomain, repairable: error instanceof ValidationError,
        data: { error: toUserMessage(error), code: error instanceof AppError ? error.code : "DASHBOARD_TOOL_ERROR" },
      };
    }
  }
  return {
    toolName,
    data,
    domain: requiredDomain,
  };
}
