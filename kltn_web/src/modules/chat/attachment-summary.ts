import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "@/lib/actor";
import { audit } from "@/lib/audit";
import { AppError } from "@/lib/errors";
import { loadFile } from "@/lib/storage";
import { AI_PROVIDER_NAMES } from "@/modules/ai/provider-catalog";
import { buildAiAccessContext } from "@/modules/ai/permissions";
import { getConfiguredAiProvider, type AiProvider, type AiTokenUsage } from "@/modules/ai/provider";
import { extractAiDocument } from "@/modules/ai/document-extraction";
import { summarizeAiDocument } from "@/modules/ai/document-summary";
import { AI_DOCUMENT_DEFAULT_MESSAGE, publicDocumentMetadata } from "@/modules/ai/document-schema";
import { analyzeAiRequest } from "@/modules/ai/request-analysis";
import { getChatAttachmentForDownload } from "./service";
import { AI_DOCUMENT_OPERATION_TIMEOUT_MS, createAiOperationSignal, normalizeAiCancellation, throwIfAiCancelled, waitForAiOperation } from "@/modules/ai/cancellation";

export const ChatAttachmentSummaryRequestSchema = z.object({ provider: z.enum(AI_PROVIDER_NAMES).optional() }).strict();

export async function summarizeChatAttachment(
  actor: Actor,
  attachmentId: string,
  input: z.infer<typeof ChatAttachmentSummaryRequestSchema>,
  dependencies: { provider?: AiProvider; signal?: AbortSignal } = {},
) {
  throwIfAiCancelled(dependencies.signal);
  const access = await buildAiAccessContext(actor);
  // This lookup rechecks the active account and conversation membership. CEO
  // status/AI rights alone never grant access to a coworker's private file.
  const attachment = await getChatAttachmentForDownload(access.userId, attachmentId);
  const requestId = randomUUID();
  const usage: AiTokenUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  const addUsage = (tokens: AiTokenUsage) => {
    usage.inputTokens += tokens.inputTokens; usage.outputTokens += tokens.outputTokens; usage.totalTokens += tokens.totalTokens;
  };
  const operation = createAiOperationSignal(dependencies.signal, AI_DOCUMENT_OPERATION_TIMEOUT_MS);
  try {
    throwIfAiCancelled(operation.signal);
    const provider = dependencies.provider ?? await getConfiguredAiProvider(input.provider);
    if (!provider || provider.name === "foundation") throw new AppError("AI_NOT_CONFIGURED", "Chưa cấu hình model AI để tóm tắt tệp. Vui lòng liên hệ quản trị viên.", 503);
    throwIfAiCancelled(operation.signal);
    // Configuration/model lookups can take time. Recheck before touching storage.
    await buildAiAccessContext(actor);
    await getChatAttachmentForDownload(access.userId, attachmentId);
    throwIfAiCancelled(operation.signal);
    const file = await waitForAiOperation(loadFile(attachment.storageKey, { signal: operation.signal }), operation.signal);
    const document = await extractAiDocument(file, attachment.originalName, { signal: operation.signal });
    const analysis = await analyzeAiRequest(provider, AI_DOCUMENT_DEFAULT_MESSAGE, [], addUsage, null, document, operation.signal);
    if (analysis.scope !== "in_scope" || analysis.intent !== "document") {
      throw new AppError("AI_DOCUMENT_OUT_OF_SCOPE", "AI chỉ tóm tắt tài liệu nghiệp vụ ERP/CRM, kế toán-thuế và quy trình nội bộ; tệp này chưa được xác định thuộc phạm vi đó.", 422);
    }
    const answer = await summarizeAiDocument(provider, document, AI_DOCUMENT_DEFAULT_MESSAGE, addUsage, undefined, operation.signal);
    throwIfAiCancelled(operation.signal);
    // OCR and model rounds may outlive a permission/membership change. A cached
    // attachment descriptor is not authority to reveal the eventual answer.
    await buildAiAccessContext(actor);
    await getChatAttachmentForDownload(access.userId, attachmentId);
    throwIfAiCancelled(operation.signal);
    await audit({ userId: access.userId, action: "chat.attachment.summarized", entityType: "ChatAttachment", entityId: attachmentId,
      detail: JSON.stringify({ requestId, provider: provider.name, model: provider.model, totalTokens: usage.totalTokens }) });
    // Deliberately private and transient: no chat message, realtime broadcast,
    // AI history snapshot or copy of this file is created.
    return { requestId, answer, document: publicDocumentMetadata(document) };
  } catch (failure) {
    throw normalizeAiCancellation(failure, operation.signal);
  } finally {
    operation.dispose();
  }
}
