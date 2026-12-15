import { randomUUID } from "node:crypto";
import { AiMessageRole } from "@prisma/client";
import type { Actor } from "@/lib/actor";
import { audit } from "@/lib/audit";
import { AppError, ForbiddenError, ValidationError } from "@/lib/errors";
import { appendAiMessage, getRecentAiHistory, resolveAiConversation } from "./history";
import { AI_DATA_DOMAINS, assertAiDomainAccess, buildAiAccessContext, type AiAccessContext } from "./permissions";
import { buildAiSystemPrompt, buildKnowledgeSystemPrompt } from "./prompts";
import {
  foundationAiProvider,
  getConfiguredAiProvider,
  type AiProvider,
  type AiProviderInput,
  type AiProviderResult,
  type AiTokenUsage,
  type FunctionCallResponse,
} from "./provider";
import { AiMutationConfirmationSchema, AiSourceSchema, type AiChatRequest, type AiChatResponse } from "./schema";
import { guardAiRequest, classifyAiSystemIntent } from "./scope-policy";
import { executeFunctionCall } from "./tools/executor";
import {
  AI_STATIC_TOOL_POLICIES,
  filterToolsForAccess,
} from "./tools/tool-declarations";
import {
  applyAiToolRouteDefaults,
  getStaticToolNamesForProvider,
  routeAnalyzedAiRequest,
} from "./tool-routing";
import {
  extractGroundedAggregate,
  extractGroundedBreakdown,
  extractGroundedRecords,
  formatGroundedAggregateAnswer,
  formatGroundedBreakdownAnswer,
  formatGroundedRecordAnswer,
} from "./grounded-response";
import type { AiChatActivity, AiChatProgressSink } from "./chat-stream";
import type { AiProviderName } from "./provider-catalog";
import { buildAiSlashHelpText, parseAiSlashCommand } from "./slash-commands";
import { createAiExport } from "./export-service";
import { requestedExportFormats, exportSuccessMessage, isFormatOnlyExport, AI_EXPORT_LABELS } from "./export-format";
import { getAiProviderSettings } from "./settings";
import { AiProviderRequestError, isRetryableAiProviderError } from "./provider-error";
import { analyzeAiRequest, AI_DOCUMENT_SOURCE_CLARIFICATION, type RequestAnalysis } from "./request-analysis";
import { knowledgeSources, refreshKnowledgeHistory, resolveKnowledgeTurnScope, buildKnowledgeTurnContext, buildKnowledgeEvidenceFrame, buildKnowledgeEvidenceMessage, type KnowledgeTurnScope } from "./knowledge-context";
import { getGuidePageContext, renderUserGuide } from "./user-guides";
import { loadAiNavigationConfig } from "./navigation-context";
import { KnowledgeSearchMemory } from "./knowledge-search-memory";
import { getAiReadResourceDefinition } from "./resource-registry";
import { accessibleAiHistory, buildAiChart, refreshReferencedData } from "./conversation-context";
import { publicDocumentMetadata, readAiDocumentContext, type AiExtractedDocument } from "./document-schema";
import { summarizeAiDocument } from "./document-summary";
import { AI_DOCUMENT_OPERATION_TIMEOUT_MS, createAiOperationSignal, normalizeAiCancellation, throwIfAiCancelled } from "./cancellation";

const DOMAIN_LABELS: Record<(typeof AI_DATA_DOMAINS)[number], string> = {
  sales: "Kinh doanh",
  crm: "Khách hàng",
  contracts: "Hợp đồng",
  tasks: "Vận hành & Công việc",
  finance: "Tài chính & Công nợ",
  hr: "Nhân sự & Chấm công",
};

const MAX_ERP_TOOL_CALL_ROUNDS = 3;
const MAX_DASHBOARD_TOOL_CALL_ROUNDS = 5;

function toConfiguredProviderName(providerName: AiProvider["name"]): AiProviderName | undefined {
  if (providerName === "ollama") return "OLLAMA";
  if (providerName === "groq") return "GROQ";
  if (providerName === "openrouter") return "OPENROUTER";
  if (providerName === "gemini") return "GEMINI";
  if (providerName === "openai") return "OPENAI";
  return undefined;
}

function getAiToolActivity(toolName: string): AiChatActivity {
  if (toolName === "query_records") return "erp_query";
  if (toolName === "export_report") return "report_export";
  if (toolName === "search_knowledge") return "knowledge_search";
  if (toolName === "manage_dynamic_dashboard") return "dashboard_prepare";
  return "business_processing";
}

export type AiChatControllerDependencies = {
  provider?: AiProvider;
  fallbackProvider?: AiProvider | null;
  onProgress?: AiChatProgressSink;
  /** Populated ONLY by server-side file extraction, never accepted as client JSON. */
  document?: AiExtractedDocument;
  loadDocument?: (signal?: AbortSignal) => Promise<AiExtractedDocument>;
  signal?: AbortSignal;
  /** Server-owned surface restriction; mobile supports questions and exports only. */
  readOnly?: boolean;
};

type UsageAccumulator = AiTokenUsage & {
  provider: string;
  model: string;
  toolCallCount: number;
};

function addUsage(target: UsageAccumulator, usage: AiTokenUsage): void {
  target.inputTokens += usage.inputTokens;
  target.outputTokens += usage.outputTokens;
  target.totalTokens += usage.totalTokens;
}

export async function handleAiChat(
  actor: Actor,
  input: AiChatRequest,
  dependencies: AiChatControllerDependencies = {},
): Promise<AiChatResponse> {
  throwIfAiCancelled(dependencies.signal);
  const requestId = randomUUID();
  dependencies.onProgress?.({ type: "status", message: "Đang xác thực phạm vi truy cập…" });
  const access = await buildAiAccessContext(actor);
  const startedAt = Date.now();
  const usage: UsageAccumulator = {
    provider: "foundation",
    model: "foundation",
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    toolCallCount: 0,
  };

  const operation = createAiOperationSignal(dependencies.signal,
    dependencies.loadDocument || dependencies.document ? AI_DOCUMENT_OPERATION_TIMEOUT_MS : undefined);
  dependencies = { ...dependencies, signal: operation.signal };
  try {
    throwIfAiCancelled(operation.signal);
    const response = await executeAiChat(access, input, dependencies, requestId, usage);
    throwIfAiCancelled(operation.signal);
    await audit({
      userId: access.userId,
      action: response.status === "rejected" ? "ai.request.rejected" : "ai.request.completed",
      entityType: "AiRequest",
      entityId: requestId,
      detail: JSON.stringify({
        domain: response.domain,
        provider: usage.provider,
        model: usage.model,
        totalTokens: usage.totalTokens,
        toolCallCount: usage.toolCallCount,
        latencyMs: Date.now() - startedAt,
      }),
    });
    return response;
  } catch (failure) {
    const error = normalizeAiCancellation(failure, operation.signal);
    await audit({
      userId: access.userId,
      action: "ai.request.failed",
      entityType: "AiRequest",
      entityId: requestId,
      detail: JSON.stringify({
        provider: usage.provider,
        model: usage.model,
        totalTokens: usage.totalTokens,
        toolCallCount: usage.toolCallCount,
        errorCode: error instanceof AppError ? error.code : "AI_UNEXPECTED_ERROR",
        ...(error instanceof AiProviderRequestError ? {
          errorOrigin: error.errorOrigin,
          upstreamStatus: error.upstreamStatus,
          upstreamCode: error.upstreamCode,
          rateLimitKind: error.rateLimitKind,
          retryAfterMs: error.retryAfterMs,
          quotaUnavailable: error.quotaUnavailable,
          quotaLimits: error.quotaLimits,
        } : {}),
      }),
    });
    throw error;
  } finally {
    operation.dispose();
  }
}

async function executeAiChat(
  access: AiAccessContext,
  input: AiChatRequest,
  dependencies: AiChatControllerDependencies,
  requestId: string,
  usage: UsageAccumulator,
): Promise<AiChatResponse> {
  throwIfAiCancelled(dependencies.signal);
  // Existing conversations are resolved before scope classification so short
  // follow-up messages can inherit business context without trusting a client flag.
  let conversation = input.conversationId
    ? await resolveAiConversation(access.userId, input.conversationId, input.message)
    : null;
  let recentHistory = conversation
    ? await getRecentAiHistory(access.userId, conversation.id)
    : [];
  // Resolve an existing conversation's owner before parsing an upload.
  throwIfAiCancelled(dependencies.signal);
  if (dependencies.loadDocument) dependencies = { ...dependencies, document: await dependencies.loadDocument(dependencies.signal) };
  throwIfAiCancelled(dependencies.signal);

  const slashResult = parseAiSlashCommand(input.message);
  if (slashResult.kind === "invalid") {
    throw new ValidationError(slashResult.message);
  }
  const slashCommand = slashResult.kind === "command" ? slashResult.name : null;
  const effectiveMessage = slashResult.query;

  if (slashCommand === "help") {
    if (!conversation) {
      conversation = await resolveAiConversation(access.userId, undefined, input.message);
    }
    throwIfAiCancelled(dependencies.signal);
    const answer = buildAiSlashHelpText();
    usage.provider = "system";
    usage.model = "slash-command";
    await appendAiMessage(conversation.id, {
      role: AiMessageRole.USER,
      content: input.message,
    });
    throwIfAiCancelled(dependencies.signal);
    await appendAiMessage(conversation.id, {
      role: AiMessageRole.ASSISTANT,
      content: answer,
      requestId,
      domain: "system",
      intent: "CAPABILITIES",
      status: "answered",
      provider: "system",
    });
    return {
      requestId,
      conversationId: conversation.id,
      answer,
      domain: "system",
      intent: "CAPABILITIES",
      status: "answered",
      sources: [],
      confirmations: [],
      artifacts: [], charts: [],
      documents: [],
    };
  }

  if (slashCommand === "export" && isFormatOnlyExport(effectiveMessage)) {
    if (!conversation) {
      throw new ValidationError("Chưa có nội dung nào trong cuộc hội thoại để xuất tệp.");
    }
    usage.provider = "system";
    usage.model = "export_report";
    throwIfAiCancelled(dependencies.signal);
    dependencies.onProgress?.({ type: "tool_start", activity: "report_export" });
    const formats = requestedExportFormats(effectiveMessage);
    if (!formats.length) formats.push("xlsx");
    const exports = [];
    const failures: string[] = [];
    for (const format of formats) {
      try {
        exports.push(await createAiExport({ format, source: "conversation" }, access, conversation.id, requestId, { signal: dependencies.signal }));
      } catch (error) {
        throwIfAiCancelled(dependencies.signal);
        if (!exports.length) throw error;
        failures.push(`Chưa tạo được tệp ${AI_EXPORT_LABELS[format]}: ${error instanceof AppError ? error.userMessage : "Vui lòng thử lại."}`);
      }
      usage.toolCallCount++;
    }
    const exported = exports[0];
    dependencies.onProgress?.({ type: "tool_end", activity: "report_export" });
    const answer = [exportSuccessMessage(exports.map(item => item.artifact.format)), ...failures].join("\n\n");
    throwIfAiCancelled(dependencies.signal);
    await appendAiMessage(conversation.id, { role: AiMessageRole.USER, content: input.message });
    throwIfAiCancelled(dependencies.signal);
    await appendAiMessage(conversation.id, {
      role: AiMessageRole.ASSISTANT, content: answer, requestId,
      domain: exported.domain, intent: "DATA_QUERY", status: "answered", provider: "system", groundedData: { exportedDocument: true },
    });
    return {
      requestId, conversationId: conversation.id, answer,
      domain: exported.domain, intent: "DATA_QUERY", status: "answered",
      sources: [{ title: "Xuất tệp", kind: "erp_data", reference: "export_report" }],
      confirmations: [], artifacts: exports.map(item => item.artifact), charts: [],
    };
  }

  if (slashCommand === "dashboard" && access.role !== "CEO") {
    throw new ForbiddenError("Chỉ Ban giám đốc được sử dụng lệnh /dashboard.");
  }

  // 2. Xử lý system intents nhanh (greeting, capabilities)
  const systemIntent = !slashCommand || slashCommand === "ask"
    ? classifyAiSystemIntent(effectiveMessage)
    : null;
  if (systemIntent) {
    const allowedLabels = AI_DATA_DOMAINS
      .filter((d) => access.allowedDomains.has(d))
      .map((d) => DOMAIN_LABELS[d]);

    const answer = systemIntent === "GREETING"
      ? `Xin chào! Tôi là Trợ lý AI nội bộ. Tôi có thể tra cứu dữ liệu: ${allowedLabels.join(", ") || "chưa có phân hệ nào"}. Hãy hỏi tôi về nghiệp vụ ERP/CRM bạn cần xử lý.`
      : `Tôi hỗ trợ nghiệp vụ ERP/CRM nội bộ. Phạm vi hiện tại: ${allowedLabels.join(", ") || "chưa có phân hệ nào"}.`;

    return {
      requestId,
      conversationId: input.conversationId ?? null,
      answer,
      domain: "system",
      intent: systemIntent,
      status: "answered",
      sources: [],
      confirmations: [],
      artifacts: [], charts: [],
      documents: [],
    };
  }

  // 3. Hội thoại & lịch sử
  if (!conversation) {
    conversation = await resolveAiConversation(access.userId, undefined, input.message);
    recentHistory = [];
  }
  throwIfAiCancelled(dependencies.signal);
  await appendAiMessage(conversation.id, {
    role: AiMessageRole.USER,
    content: input.message,
    groundedData: dependencies.document ? { kind: "document_attachment", document: publicDocumentMetadata(dependencies.document) } : undefined,
  });
  dependencies.onProgress?.({ type: "accepted", conversationId: conversation.id });

  // 4. Chọn provider & chuẩn bị tools
  const configuredProvider = dependencies.provider ?? await getConfiguredAiProvider(input.provider);
  let provider = configuredProvider ?? foundationAiProvider;
  usage.provider = provider.name;
  usage.model = provider.model;

  const switchToFallback = async (error: unknown) => {
    throwIfAiCancelled(dependencies.signal);
    if (provider.name !== "openrouter" || !isRetryableAiProviderError(error)) throw error;
    let fallback = dependencies.fallbackProvider;
    if (fallback === undefined && !dependencies.provider) {
      const settings = await getAiProviderSettings();
      fallback = settings.enabledProviders.includes("OLLAMA") ? await getConfiguredAiProvider("OLLAMA") : null;
    }
    if (fallback?.name !== "ollama" || !fallback.supportsFunctionCalling) throw error;
    await audit({
      userId: access.userId, action: "ai.provider.fallback", entityType: "AiRequest", entityId: requestId,
      detail: JSON.stringify({ fromProvider: provider.name, fromModel: provider.model,
        toProvider: fallback.name, toModel: fallback.model,
        errorCode: error instanceof AppError ? error.code : "AI_PROVIDER_ERROR" }),
    });
    dependencies.onProgress?.({ type: "status", message: `AI ${provider.model} gặp sự cố; chuyển sang ${fallback.model}.` });
    provider = fallback;
    usage.provider = provider.name;
    usage.model = provider.model;
  };

  const finish = async (
    answer: string,
    intent: AiChatResponse["intent"],
    domain: AiChatResponse["domain"] = "system",
    status: AiChatResponse["status"] = "answered",
    extra: Partial<Pick<AiChatResponse, "sources" | "charts" | "documents" | "artifacts">> = {},
    groundedData?: unknown,
  ): Promise<AiChatResponse> => {
    throwIfAiCancelled(dependencies.signal);
    const response: AiChatResponse = {
      requestId, conversationId: conversation!.id, answer, intent, domain, status,
      sources: [], confirmations: [], artifacts: [], charts: [], documents: [], ...extra,
    };
    await appendAiMessage(conversation!.id, {
      role: AiMessageRole.ASSISTANT, content: answer, requestId, intent, domain, status,
      provider: provider.name, sources: response.sources, groundedData,
    });
    return response;
  };

  // No semantic model available: keep an explicitly limited offline mode,
  // never pretend that a regex result is a semantic classification.
  if (provider.name === "foundation") {
    if (dependencies.document) return finish("Chưa cấu hình model AI để đọc và tóm tắt tệp. Vui lòng chọn model đã được quản trị viên cấu hình.", "CLARIFICATION", "system", "foundation");
    const guard = guardAiRequest(effectiveMessage, recentHistory.map((item) => item.content));
    if (!guard.allowed) return finish(guard.reason, guard.intent, "out_of_scope", "rejected");
    return finish("Chưa có model AI để hiểu câu hỏi và ngữ cảnh. Vui lòng cấu hình nhà cung cấp AI; chế độ offline chưa hỗ trợ tra cứu hoặc thao tác nghiệp vụ.", "CLARIFICATION", "system", "foundation");
  }
  // Access-filtered history is server-owned, never supplied as a trusted flag
  // by the browser. Re-query referenced snapshots before using their values.
  recentHistory = accessibleAiHistory(await refreshKnowledgeHistory(recentHistory, access), access);
  throwIfAiCancelled(dependencies.signal);
  dependencies.onProgress?.({ type: "status", message: "Đang hiểu câu hỏi và ngữ cảnh…" });
  const onRateLimitWait = (milliseconds: number) => dependencies.onProgress?.({ type: "status",
    message: `Đang chờ hạn mức ${provider.model} phục hồi (khoảng ${Math.max(1, Math.ceil(milliseconds / 1000))} giây)…` });
  const currentPage = getGuidePageContext(access, input.uiContext?.pathname);
  const classify = () => analyzeAiRequest(provider, effectiveMessage, recentHistory, (tokens) => addUsage(usage, tokens), slashCommand, dependencies.document, dependencies.signal, onRateLimitWait, currentPage);
  let analysis: RequestAnalysis;
  try { analysis = await classify(); }
  catch (error) { await switchToFallback(error); analysis = await classify(); }
  await audit({
    userId: access.userId, action: "ai.request.classified", entityType: "AiRequest", entityId: requestId,
    detail: JSON.stringify({ scope: analysis.scope, intent: analysis.intent, domains: analysis.domains,
      resource: analysis.resource, referenceMessageId: analysis.referenceMessageId,
      knowledgeDocumentIds: analysis.knowledgeDocumentIds ?? null,
      knowledgeSourceMode: analysis.knowledgeSourceMode ?? null,
      knowledgeScopeMode: analysis.knowledgeScopeMode ?? "all",
      provider: provider.name, model: provider.model }),
  });
  if (analysis.scope === "out_of_scope") {
    return finish("Tôi chỉ hỗ trợ nghiệp vụ và hướng dẫn sử dụng hệ thống ERP/CRM kế toán thuế. Câu hỏi này nằm ngoài phạm vi đó.", "OUT_OF_SCOPE", "out_of_scope", "rejected");
  }
  if (analysis.scope === "unclear") return finish(analysis.clarification!, "CLARIFICATION");

  if (slashCommand === "export" && analysis.intent === "read" && analysis.resource) {
    analysis = { ...analysis, intent: "export", exportSource: "data", referenceMessageId: null };
  }

  // A file never authorizes ERP tools, even when the classifier proposes them.
  // Documents were supplied by this user; record-level ERP access remains a
  // separate capability. Internal chat summaries use live attachment ACL instead.
  if (dependencies.document && analysis.intent !== "document") {
    return finish("Khi đính kèm tệp, tôi chỉ đọc và tóm tắt nội dung tệp. Hãy gửi yêu cầu tra cứu hoặc thay đổi dữ liệu hệ thống trong một tin nhắn riêng.", "CLARIFICATION");
  }
  const referencedDocument = analysis.referenceMessageId
    ? readAiDocumentContext(recentHistory.find((item) => item.id === analysis.referenceMessageId)?.groundedData)
    : null;
  if (analysis.intent === "document" || (analysis.intent === "explain" && referencedDocument)) {
    if (slashCommand && slashCommand !== "ask") return finish("Hãy dùng tin nhắn thường để đọc hoặc tóm tắt tệp, không dùng chế độ dashboard/phân tích/xuất báo cáo.", "CLARIFICATION");
    const document = dependencies.document ?? referencedDocument;
    if (!document) return finish(AI_DOCUMENT_SOURCE_CLARIFICATION, "CLARIFICATION");
    const answer = await summarizeAiDocument(provider, document, analysis.resolvedQuery,
      (tokens) => addUsage(usage, tokens),
      (message) => dependencies.onProgress?.({ type: "status", message }), dependencies.signal);
    return finish(answer, "DOCUMENT_SUMMARY", "knowledge", "answered", {
      documents: [publicDocumentMetadata(document)],
      sources: [{ title: document.name, kind: "knowledge", reference: "uploaded_document" }],
    }, { kind: "uploaded_document", document });
  }

  // Slash modes may narrow capabilities but cannot silently reinterpret a guide
  // as a data query or a request to create a dashboard.
  if ((slashCommand === "ask" && ["dashboard", "mutation", "export"].includes(analysis.intent))
    || (slashCommand === "analytics" && !["read", "analytics"].includes(analysis.intent))
    || (slashCommand === "export" && analysis.intent !== "export")
    || (slashCommand === "dashboard" && analysis.intent !== "dashboard")) {
    return finish("Ý định câu hỏi không phù hợp với chế độ đang chọn. Bạn có thể gửi lại câu hỏi không kèm lệnh / để tôi chọn cách hỗ trợ phù hợp.", "CLARIFICATION");
  }
  if (analysis.intent === "guide") {
    // Only the classifier chooses an ID; it never writes navigation instructions.
    // Permissions were refreshed from the DB at the start of this request.
    let menuConfig;
    try { menuConfig = await loadAiNavigationConfig(); }
    catch { return finish("Chưa kiểm tra được cấu hình menu hiện tại. Vui lòng thử lại; tôi chưa xác nhận đường dẫn thao tác hoặc thay đổi dữ liệu.", "GUIDANCE"); }
    const guide = renderUserGuide(analysis.guideId, access, menuConfig, input.uiContext?.pathname);
    return finish(guide.answer, "GUIDANCE", "system", "answered", {
      sources: [{ title: guide.title, kind: "knowledge", reference: guide.reference }],
    });
  }
  if (analysis.intent === "mutation") {
    return finish("AI chưa có công cụ chuyên biệt để thực hiện thao tác này. Bạn hãy dùng màn hình nghiệp vụ tương ứng; đây là giới hạn công cụ, không phải kết luận bạn thiếu quyền.", "GUIDANCE");
  }
  // Explanation/navigation alone does not require reading domain records.
  if (["read", "analytics", "visualize", "dashboard", "export"].includes(analysis.intent)
    && !(analysis.intent === "export" && analysis.exportSource === "draft")) {
    for (const domain of analysis.domains) assertAiDomainAccess(access, domain);
  }
  let referencedContext = "";
  const knowledgeReference = analysis.referenceMessageId && ["knowledge", "explain"].includes(analysis.intent)
    ? recentHistory.find((item) => item.role === "assistant" && item.id === analysis.referenceMessageId) : undefined;
  const referencedKnowledgeSources = knowledgeReference ? knowledgeSources(knowledgeReference) : [];
  const isKnowledgeTurn = analysis.intent === "knowledge" || (analysis.intent === "explain" && analysis.domains.includes("knowledge"));
  const knowledgeScope: KnowledgeTurnScope = isKnowledgeTurn ? resolveKnowledgeTurnScope(analysis, recentHistory) : { sources: [] };
  if (knowledgeScope.clarification) return finish(knowledgeScope.clarification, "CLARIFICATION");
  const knowledgeDocumentIds = knowledgeScope.documentIds ?? [];
  if (knowledgeDocumentIds.length > 20) return finish("Câu trả lời được nhắc tới có nhiều nguồn tài liệu. Bạn muốn áp dụng văn bản nào? Hãy nêu tên hoặc số hiệu văn bản.", "CLARIFICATION");
  if (analysis.intent === "visualize") {
    if (!analysis.referenceMessageId) return finish("Bạn muốn vẽ biểu đồ từ bảng dữ liệu nào? Hãy yêu cầu thống kê hoặc chỉ rõ bảng trong cuộc hội thoại.", "CLARIFICATION");
    try {
      const refreshed = await refreshReferencedData(analysis.referenceMessageId, recentHistory, access);
      const chart = buildAiChart(refreshed.data, analysis.referenceMessageId);
      usage.toolCallCount += 1;
      return finish("Biểu đồ dưới đây dùng dữ liệu được truy vấn lại theo quyền hiện tại. Chưa tạo hoặc lưu dashboard.", "VISUALIZATION", refreshed.domain, "answered", {
        charts: [chart], sources: [{ title: "Kết quả truy vấn nguồn", kind: "erp_data", reference: analysis.referenceMessageId }],
      }, { resource: refreshed.data.resource, queryPlan: refreshed.data.queryPlan,
        visualization: { sourceMessageId: analysis.referenceMessageId } });
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
      return finish(error.userMessage, "CLARIFICATION");
    }
  }
  if (analysis.intent === "explain" && analysis.referenceMessageId) {
    const reference = recentHistory.find((item) => item.id === analysis.referenceMessageId);
    if (reference?.groundedData && !referencedKnowledgeSources.length) {
      const refreshed = await refreshReferencedData(analysis.referenceMessageId, recentHistory, access);
      usage.toolCallCount += 1;
      referencedContext = `\nDữ liệu tham chiếu đã truy vấn lại (chỉ dùng để giải thích, không tự thay đổi số liệu): ${JSON.stringify(refreshed.data)}`;
    }
  }
  const allowedDomainLabels = AI_DATA_DOMAINS
    .filter((d) => access.allowedDomains.has(d))
    .map((d) => DOMAIN_LABELS[d]);
  const toolRoute = routeAnalyzedAiRequest(analysis, access.allowedDomains, slashCommand, effectiveMessage);
  if (slashCommand === "export" && toolRoute.exportSource === "conversation" && !toolRoute.exportSourceMessageId) {
    return finish("Bạn muốn xuất dữ liệu nào, hoặc muốn xuất câu trả lời nào trong cuộc hội thoại?", "CLARIFICATION");
  }
  const exportDomain = analysis.domains.find(domain => access.allowedDomains.has(domain)) ?? "system";
  if (analysis.intent === "export") toolRoute.exportFormat = requestedExportFormats(effectiveMessage)[0] ?? toolRoute.exportFormat;
  dependencies.onProgress?.({ type: "status", message: "Đang phân tích yêu cầu…" });

  let availableTools = undefined;
  if (provider.supportsFunctionCalling) {
    const routedStaticToolNames = getStaticToolNamesForProvider(toolRoute, provider.name);
    availableTools = filterToolsForAccess(access)
      .filter((tool) => !dependencies.readOnly || tool.name !== "manage_dynamic_dashboard")
      .filter((tool) => routedStaticToolNames.has(tool.name))
      .map((tool) => {
        if (tool.name !== "query_records") return tool;
        const resources = tool.parameters.properties.resource.enum as string[];
        return { ...tool, parameters: { ...tool.parameters, properties: { ...tool.parameters.properties,
          resource: { ...tool.parameters.properties.resource, enum: resources.filter((resource) => {
            const definition = getAiReadResourceDefinition(resource);
            return definition && toolRoute.queryDomains.has(definition.domain);
          }) },
        } } };
      });
  }

  if (
    toolRoute.requiredToolName
    && !availableTools?.some((tool) => tool.name === toolRoute.requiredToolName)
  ) {
    if (!provider.supportsFunctionCalling) {
      throw new AppError(
        "AI_COMMAND_TOOL_UNAVAILABLE",
        `Model ${provider.model} không hỗ trợ công cụ bắt buộc của lệnh /${slashCommand}.`,
        503,
      );
    }
    if (slashCommand === "dashboard") {
      if (dependencies.readOnly) throw new ForbiddenError("Vui lòng tạo hoặc chỉnh sửa dashboard trên giao diện web.");
      throw new ForbiddenError("Chỉ Ban giám đốc được sử dụng lệnh /dashboard.");
    }
    throw new ForbiddenError(slashCommand
      ? `Bạn không có quyền sử dụng lệnh /${slashCommand} với dữ liệu hiện tại.`
      : "Bạn không có quyền thực hiện thao tác được yêu cầu qua AI.");
  }
  const requiredToolName = toolRoute.requiredToolName
    && availableTools?.some((tool) => tool.name === toolRoute.requiredToolName)
    ? toolRoute.requiredToolName
    : undefined;

  let emittedProviderText = false;
  const providerInput: AiProviderInput = {
    systemPrompt: `${isKnowledgeTurn ? buildKnowledgeSystemPrompt() : buildAiSystemPrompt()}\nÝ định đã phân tích: ${analysis.intent}. ${referencedContext}\n${dependencies.readOnly ? "Người dùng đang ở mobile: chỉ hỏi đáp, tra cứu và xuất tệp. Hướng dẫn chuyển sang web nếu cần tạo/chỉnh sửa dashboard; không yêu cầu hoặc hứa thực hiện công cụ thay đổi dữ liệu." : ""}\n${isKnowledgeTurn ? buildKnowledgeTurnContext(effectiveMessage, analysis.resolvedQuery, knowledgeScope.sources, knowledgeDocumentIds.length > 0) : ""}`,
    message: isKnowledgeTurn ? effectiveMessage : analysis.resolvedQuery,
    domain: "system",
    intent: analysis.intent === "explain" ? "EXPLANATION" : "DATA_QUERY",
    allowedDomainLabels,
    history: isKnowledgeTurn ? [] : slashCommand ? recentHistory.filter((item) => !item.content.startsWith("/help")) : recentHistory,
    tools: availableTools,
    requiredToolName,
    onTextDelta(delta) {
      throwIfAiCancelled(dependencies.signal);
      emittedProviderText = true;
      dependencies.onProgress?.({ type: "token", delta });
    },
    signal: dependencies.signal,
    onRateLimitWait,
  };

  // 5. Knowledge searches are model-directed, within the existing cancellation
  // and operation deadline. ERP execution keeps its separate bounded workflow.
  const generate = async () => {
    throwIfAiCancelled(dependencies.signal);
    dependencies.onProgress?.({ type: "status", message: `AI ${provider.model} đang xử lí…` });
    const generated = await provider.generate(providerInput);
    addUsage(usage, generated.usage);
    throwIfAiCancelled(dependencies.signal);
    if (requiredToolName && !generated.functionCalls.some((call) => call.name === requiredToolName)) {
      throw new AppError("AI_TOOL_REQUIRED", `AI ${provider.model} chưa gọi được công cụ bắt buộc cho yêu cầu này.`, 502);
    }
    return generated;
  };
  let result: AiProviderResult;
  try {
    result = await generate();
  } catch (error) {
    // Only switch before executing tools. Continuation state/decisions never mix models.
    if (emittedProviderText) throw error;
    await switchToFallback(error);
    result = await generate();
  }
  const toolsUsed: string[] = [];
  const domainsAccessed = new Set<string>();
  const pendingConfirmations = new Map<string, AiChatResponse["confirmations"][number]>();
  const responseArtifacts = new Map<string, AiChatResponse["artifacts"][number]>();
  const exportFailures: string[] = [];
  const responseSources = new Map<string, AiChatResponse["sources"][number]>();
  const groundedAggregates: NonNullable<ReturnType<typeof extractGroundedAggregate>>[] = [];
  const groundedBreakdowns: NonNullable<ReturnType<typeof extractGroundedBreakdown>>[] = [];
  const groundedRecords: NonNullable<ReturnType<typeof extractGroundedRecords>>[] = [];
  let latestGroundedData: unknown = null;
  let lastExportArgs: Record<string, unknown> | null = null;
  const verifiedQueryPlans = new Map<string, { resource: string; queryPlan: Record<string, unknown> }>();
  let continuationState = result.continuationState;
  let lastToolError: string | null = null;
  let synthesisFailed = false;
  let knowledgeFound: boolean | null = null;
  const knowledgeEvidence: unknown[] = [];
  const knowledgeSearchMemory = new KnowledgeSearchMemory();
  const discoveredKnowledgeDocumentIds = new Set<string>();
  const readDashboardIds = new Map<string, string>();
  const maxToolRounds = analysis.intent === "dashboard" ? MAX_DASHBOARD_TOOL_CALL_ROUNDS : MAX_ERP_TOOL_CALL_ROUNDS;

  for (let round = 0; result.functionCalls.length > 0
    && (isKnowledgeTurn || round < maxToolRounds); round++) {
    throwIfAiCancelled(dependencies.signal);
    if (result.functionCalls.some((call) => !availableTools?.some((tool) => tool.name === call.name))) {
      throw new ForbiddenError("AI yêu cầu công cụ nằm ngoài phạm vi của lệnh hiện tại.");
    }
    const functionResults: FunctionCallResponse[] = [];
    const availableDashboardIds = new Map(readDashboardIds);
    let dashboardRoundError: string | null = null;

    for (const fc of result.functionCalls) {
      throwIfAiCancelled(dependencies.signal);
      const effectiveArgs = applyAiToolRouteDefaults(toolRoute, fc.name, fc.args);
      const isDashboardTool = fc.name === "manage_dynamic_dashboard";
      const dashboardTarget = isDashboardTool && typeof effectiveArgs.targetDashboard === "string" ? effectiveArgs.targetDashboard.trim() : "";
      const isDashboardUpdate = isDashboardTool && effectiveArgs.action === "update";
      const dashboardId = isDashboardUpdate ? availableDashboardIds.get(dashboardTarget) : undefined;
      if (dashboardId) effectiveArgs.targetDashboard = dashboardId;
      if (fc.name === "export_report") lastExportArgs = effectiveArgs;
      if (fc.name === "search_knowledge" && knowledgeDocumentIds.length) {
        // Scope comes from live, server-owned provenance, not a model-authored ID.
        // The model can refine queries freely inside the referenced document set.
        effectiveArgs.documentIds = knowledgeDocumentIds;
      } else if (fc.name === "search_knowledge" && isKnowledgeTurn) {
        // Start with the whole authorized library, not a model-copied history
        // filter. Refinement can use sources actually found in this turn.
        const ids = effectiveArgs.documentIds;
        if (!Array.isArray(ids) || !ids.length || ids.some((id) => !discoveredKnowledgeDocumentIds.has(id))) {
          delete effectiveArgs.documentIds;
        }
      }
      const activity = getAiToolActivity(fc.name);
      dependencies.onProgress?.({ type: "tool_start", activity });
      // Kiểm tra quyền trước khi thực thi
      const toolResult: Awaited<ReturnType<typeof executeFunctionCall>> = isDashboardUpdate && !dashboardId ? {
        toolName: fc.name, domain: "system",
        data: { error: "Cần gọi manage_dynamic_dashboard action=read cho Dashboard này trong lượt hiện tại. Sau khi đọc, dùng id trong kết quả để gọi action=update với phần thay đổi." },
      } : await executeFunctionCall(
        fc.name,
        effectiveArgs,
        access,
        conversation.id,
        toConfiguredProviderName(provider.name),
        requestId,
        ...(fc.name === "export_report" ? [{ groundedData: latestGroundedData ?? undefined,
          domain: exportDomain, signal: dependencies.signal }] : []),
      );
      dependencies.onProgress?.({ type: "tool_end", activity });
      toolsUsed.push(fc.name);
      usage.toolCallCount += 1;
      const toolFailed = Boolean(
        toolResult.data &&
        typeof toolResult.data === "object" &&
        "error" in toolResult.data,
      );
      lastToolError = toolFailed ? String((toolResult.data as { error: unknown }).error) : null;
      if (isDashboardTool && lastToolError) dashboardRoundError = lastToolError;
      if (!toolFailed) domainsAccessed.add(toolResult.domain);
      if (isDashboardTool && effectiveArgs.action === "read" && !toolFailed && toolResult.data && typeof toolResult.data === "object") {
        const { id, slug } = toolResult.data as { id?: unknown; slug?: unknown };
        if (typeof id === "string" && id) {
          for (const key of [id, slug, dashboardTarget]) {
            if (typeof key === "string" && key) readDashboardIds.set(key, id);
          }
        }
      }
      const groundedAggregate = extractGroundedAggregate(toolResult.data);
      if (groundedAggregate) {
        groundedAggregates.push(groundedAggregate);
        latestGroundedData = groundedAggregate;
      }
      const groundedBreakdown = extractGroundedBreakdown(toolResult.data);
      if (groundedBreakdown) {
        groundedBreakdowns.push(groundedBreakdown);
        latestGroundedData = groundedBreakdown;
      }
      const groundedRecordResult = extractGroundedRecords(toolResult.data);
      if (groundedRecordResult) {
        groundedRecords.push(groundedRecordResult);
        latestGroundedData = groundedRecordResult;
      }
      if ((groundedAggregate || groundedBreakdown || groundedRecordResult) && fc.name === "query_records") {
        const data = toolResult.data as Record<string, unknown>;
        verifiedQueryPlans.set(JSON.stringify(effectiveArgs), { resource: String(data.resource), queryPlan: effectiveArgs });
        latestGroundedData = { ...data, queryPlan: effectiveArgs, querySources: [...verifiedQueryPlans.values()] };
      }
      for (const artifact of toolResult.artifacts ?? []) {
        responseArtifacts.set(artifact.id, artifact);
      }

      let functionResponse = toolResult.data;
      if (fc.name === "search_knowledge" && toolResult.data && typeof toolResult.data === "object") {
        const search = knowledgeSearchMemory.record(effectiveArgs, toolResult.data);
        if (isKnowledgeTurn && provider.name === "gemini" && !toolFailed) {
          // Return current evidence to the actual pending native call. Earlier
          // responses already live in native state; do not duplicate the entire
          // accumulated frame into each response or replay conversation answers.
          functionResponse = { ...buildKnowledgeEvidenceFrame([toolResult.data]), search };
        }
        if (!toolFailed) knowledgeEvidence.push(toolResult.data);
        const results = (toolResult.data as { results?: unknown }).results;
        if (Array.isArray(results)) {
          knowledgeFound = (knowledgeFound ?? false) || results.length > 0;
          for (const item of results) {
            if (!item || typeof item !== "object") continue;
            const source = AiSourceSchema.safeParse({ ...item, kind: "knowledge" });
            if (!source.success) continue;
            if (!toolFailed && source.data.documentId) discoveredKnowledgeDocumentIds.add(source.data.documentId);
            responseSources.set(source.data.chunkId ?? `${source.data.title}:${source.data.reference ?? ""}`, source.data);
          }
        }
      }

      if (toolResult.data && typeof toolResult.data === "object" && "confirmation" in toolResult.data) {
        const parsedConfirmation = AiMutationConfirmationSchema.safeParse(
          (toolResult.data as { confirmation?: unknown }).confirmation,
        );
        if (parsedConfirmation.success) {
          pendingConfirmations.set(parsedConfirmation.data.id, parsedConfirmation.data);
        }
      }

      const tool = Object.hasOwn(AI_STATIC_TOOL_POLICIES, fc.name) ? fc.name : "unknown";
      const dashboardAction = effectiveArgs.action;
      const action = tool === "manage_dynamic_dashboard" &&
        (dashboardAction === "create" || dashboardAction === "update" || dashboardAction === "delete")
        ? dashboardAction : AI_STATIC_TOOL_POLICIES[tool]?.action ?? "read";
      const domain = [...AI_DATA_DOMAINS, "system", "knowledge"].find((item) => item === toolResult.domain);
      try {
        await audit({
          userId: access.userId, action: "ai.tool." + action, entityType: "AiTool", entityId: tool,
          detail: JSON.stringify({ domain, requestId, tool, outcome: toolFailed ? "failed" : "success" }),
        });
      } catch {
        console.error("[audit] Failed to persist AI tool telemetry");
      }

      if (isDashboardTool && lastToolError && toolResult.repairable === false) {
        throw new AppError("AI_TOOL_FAILED", lastToolError, 422);
      }

      functionResults.push({ name: fc.name, response: functionResponse });
      if (pendingConfirmations.size > 0 || responseArtifacts.size > 0) break;
    }
    if (dashboardRoundError) lastToolError = dashboardRoundError;

    // Export responses are fully deterministic and already contain a safe
    // artifact descriptor. A second provider round adds cost and could rewrite
    // the success state, so the backend completes the response directly.
    if (responseArtifacts.size > 0 || pendingConfirmations.size > 0) break;
    if (analysis.intent === "dashboard" && lastToolError && round + 1 >= maxToolRounds) break;
    // Knowledge turns may refine empty queries; the final answer still requires
    // retrieved evidence. Navigation has already completed before this loop.
    if (!isKnowledgeTurn && knowledgeFound === false && toolsUsed.every((tool) => tool === "search_knowledge")) {
      if (!["knowledge", "explain"].includes(analysis.intent) || round >= 1) {
        result = { ...result, functionCalls: [] };
        break;
      }
    }

    // Simple data answers are rendered from backend results; another model turn
    // cannot improve their accuracy and can fail after the query succeeded.
    if (toolsUsed.length === 1 && slashCommand !== "analytics" && analysis.intent !== "analytics" && (
      groundedAggregates.length > 0 || groundedBreakdowns.length > 0 || groundedRecords.length > 0
    )) break;

    // Gửi kết quả tool về cho LLM
    dependencies.onProgress?.({ type: "status", message: analysis.intent === "dashboard" && lastToolError
      ? "Đang sửa cấu hình Dashboard theo kết quả kiểm tra…" : "Đang tổng hợp câu trả lời…" });
    const continuationInput = toolsUsed.length === 1
      && (groundedAggregates.length > 0 || groundedBreakdowns.length > 0 || groundedRecords.length > 0)
      ? { ...providerInput, requiredToolName: lastToolError ? requiredToolName : undefined, onTextDelta: undefined }
      : { ...providerInput, requiredToolName: lastToolError || (!isKnowledgeTurn && knowledgeFound === false) ? requiredToolName : undefined,
          ...(knowledgeFound === false ? { onTextDelta: undefined } : {}) };
    try {
      // Gemini must receive native functionResponses with its original call IDs
      // and signed model parts. A new generate loses that tool/response pairing.
      // Other providers retain their fresh frame to avoid old answer templates.
      // Both paths keep search available; neither forces a final answer/round cap.
      result = isKnowledgeTurn && provider.name !== "gemini" ? await provider.generate({ ...continuationInput, history: [],
        message: `${knowledgeSearchMemory.toPrompt()}\n\n${buildKnowledgeEvidenceMessage(effectiveMessage, knowledgeEvidence)}` })
        : await provider.continueWithFunctionResults(continuationInput, continuationState, functionResults);
    } catch (error) {
      throwIfAiCancelled(dependencies.signal);
      if (knowledgeFound === false && toolsUsed.every((tool) => tool === "search_knowledge")) {
        result = { ...result, text: null, functionCalls: [] };
        break;
      }
      // Keep a verified data answer if synthesis fails; do not re-run tools on another model.
      if (!latestGroundedData) throw error;
      synthesisFailed = true;
      await audit({
        userId: access.userId, action: "ai.provider.synthesis_failed", entityType: "AiRequest", entityId: requestId,
        detail: JSON.stringify({ provider: provider.name, model: provider.model,
          errorCode: error instanceof AppError ? error.code : "AI_PROVIDER_ERROR" }),
      });
      result = { ...result, text: null, functionCalls: [] };
      break;
    }
    continuationState = result.continuationState;
    addUsage(usage, result.usage);
  }

  if (analysis.intent === "export" && (latestGroundedData || responseArtifacts.size > 0)) {
    const formats = requestedExportFormats(effectiveMessage);
    if (!formats.length) formats.push(toolRoute.exportFormat ?? "xlsx");
    for (const format of formats) {
      if ([...responseArtifacts.values()].some(artifact => artifact.format === format)) continue;
      throwIfAiCancelled(dependencies.signal);
      dependencies.onProgress?.({ type: "tool_start", activity: "report_export" });
      try {
        const exported = await createAiExport(latestGroundedData ? { format, source: "data" }
          : { ...lastExportArgs, format }, access, conversation.id, requestId, {
          groundedData: latestGroundedData ?? undefined, domain: exportDomain, signal: dependencies.signal,
        });
        responseArtifacts.set(exported.artifact.id, exported.artifact);
        domainsAccessed.add(exported.domain);
      } catch (error) {
        throwIfAiCancelled(dependencies.signal);
        if (!responseArtifacts.size) throw error;
        exportFailures.push(`Chưa tạo được tệp ${AI_EXPORT_LABELS[format]}: ${error instanceof AppError ? error.userMessage : "Vui lòng thử lại."}`);
      } finally {
        dependencies.onProgress?.({ type: "tool_end", activity: "report_export" });
      }
      usage.toolCallCount++;
    }
  }

  const deterministicAggregateAnswer = toolsUsed.length === 1 && analysis.intent !== "analytics"
    ? formatGroundedAggregateAnswer(groundedAggregates)
    : null;
  const deterministicBreakdownAnswer = toolsUsed.length === 1 && analysis.intent !== "analytics"
    ? formatGroundedBreakdownAnswer(groundedBreakdowns)
    : null;
  const deterministicRecordAnswer = toolsUsed.length === 1 && analysis.intent !== "analytics"
    ? formatGroundedRecordAnswer(groundedRecords)
    : null;
  const deterministicExportAnswer = responseArtifacts.size > 0
    ? [exportSuccessMessage([...responseArtifacts.values()].map(artifact => artifact.format)), ...exportFailures].join("\n\n")
    : null;
  const confirmationAnswer = pendingConfirmations.size > 0
    ? [...pendingConfirmations.values()].map((item) => item.summary).join("\n\n") + "\n\nVui lòng kiểm tra và xác nhận ở bên dưới để lưu thay đổi."
    : null;
  const recoveredData = synthesisFailed
    ? [
      ...groundedAggregates.map((item) => formatGroundedAggregateAnswer([item])),
      ...groundedBreakdowns.map((item) => formatGroundedBreakdownAnswer([item])),
      ...groundedRecords.map((item) => formatGroundedRecordAnswer([item])),
    ].filter(Boolean).join("\n\n") || null
    : null;
  const recoveredDataAnswer = recoveredData
    ? `AI chưa hoàn tất phần phân tích. Dữ liệu đã truy vấn được xác minh:\n\n${recoveredData}`
    : null;
  if (lastToolError && !latestGroundedData && !confirmationAnswer && !deterministicExportAnswer) {
    throw new AppError("AI_TOOL_FAILED", lastToolError, 422);
  }
  if (result.functionCalls.length > 0 && !latestGroundedData && !confirmationAnswer && !deterministicExportAnswer) {
    throw new AppError("AI_TOOL_LIMIT", "AI chưa hoàn tất xử lý sau số lượt công cụ cho phép. Vui lòng nêu yêu cầu cụ thể hơn.", 502);
  }
  const answer = confirmationAnswer
    ?? deterministicExportAnswer
    ?? recoveredDataAnswer
    ?? deterministicAggregateAnswer
    ?? deterministicBreakdownAnswer
    ?? deterministicRecordAnswer
    ?? (knowledgeFound === false ? ["knowledge", "explain"].includes(analysis.intent)
      ? "Chưa tìm thấy căn cứ đủ liên quan trong Kho tri thức được phép để trả lời chắc chắn câu hỏi này. Tôi chưa thể kết luận chỉ từ các đoạn đã tìm được."
      : "Không tìm thấy tài liệu nội bộ đủ liên quan để hướng dẫn chính xác. Bạn hãy nêu rõ màn hình hoặc thao tác cần hỗ trợ; đây không phải lỗi thiếu quyền." : null)
    ?? result.text?.trim();
  if (!answer) {
    throw new AppError("AI_EMPTY_RESPONSE", `AI ${provider.model} chưa tạo được phản hồi hợp lệ. Vui lòng thử lại.`, 502);
  }

  // 6. Xác định domain chính (từ tool calls hoặc fallback)
  const primaryDomain = domainsAccessed.size > 0
    ? ([...domainsAccessed][0] as AiChatResponse["domain"])
    : "system";

  // Kiểm tra quyền domain nếu xác định được domain cụ thể
  if (primaryDomain !== "system") {
    assertAiDomainAccess(access, primaryDomain);
  }

  const response: AiChatResponse = {
    requestId,
    conversationId: conversation.id,
    answer,
    domain: primaryDomain,
    intent: analysis.intent === "explain" ? "EXPLANATION" : toolsUsed.length > 0 ? "DATA_QUERY" : "KNOWLEDGE_SEARCH",
    status: "answered",
    sources: [
      ...toolsUsed
        .filter((tool) => tool !== "search_knowledge")
        .map((tool) => ({
          title: tool.replace(/_/g, " "),
          kind: "erp_data" as const,
          reference: tool,
        })),
      ...responseSources.values(),
    ],
    confirmations: [...pendingConfirmations.values()],
    artifacts: [...responseArtifacts.values()],
    charts: [],
  };

  throwIfAiCancelled(dependencies.signal);
  await appendAiMessage(conversation.id, {
    role: AiMessageRole.ASSISTANT,
    content: response.answer,
    requestId,
    domain: response.domain,
    intent: response.intent,
    status: response.status,
    provider: provider.name,
    sources: response.sources,
    confirmations: response.confirmations,
    groundedData: latestGroundedData ?? (responseArtifacts.size > 0 ? { exportedDocument: true } : null),
  });

  return response;
}
