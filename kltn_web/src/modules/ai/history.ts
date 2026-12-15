import { AiMessageRole, Prisma } from "@prisma/client";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { buildPolicySubject } from "@/lib/access-policy";
import { deriveAllowedAiDomains } from "./permissions";
import { buildAiChart } from "./conversation-context";
import { executeReadQueryPlan } from "./query-plan";
import type { AiChart } from "./chart-schema";
import { readDocumentMetadata } from "./document-schema";
import {
  AiConversationDetailSchema,
  AiConversationSummarySchema,
  AiMutationConfirmationSchema,
  AiSourceSchema,
  type AiConversationDetail,
  type AiConversationSummary,
  type AiDomain,
  type AiIntent,
  type AiMutationConfirmation,
  type AiSource,
} from "./schema";

const MAX_CONVERSATIONS = 50;
const MAX_VISIBLE_MESSAGES = 200;
export const AI_HISTORY_CONTEXT_LIMIT = 8;

export type AiHistoryMessage = {
  role: "user" | "assistant";
  content: string;
  id?: string;
  domain?: string | null;
  status?: string | null;
  groundedData?: unknown;
  sources?: AiSource[];
};

type StoredMessageInput = {
  role: AiMessageRole;
  content: string;
  requestId?: string;
  domain?: AiDomain;
  intent?: AiIntent;
  status?: "answered" | "rejected" | "foundation";
  provider?: string;
  sources?: AiSource[];
  confirmations?: AiMutationConfirmation[];
  groundedData?: unknown;
};

function createConversationTitle(message: string): string {
  const normalized = message.replace(/\s+/g, " ").trim();
  return normalized.length <= 72 ? normalized : `${normalized.slice(0, 69).trimEnd()}...`;
}

function parseSources(value: Prisma.JsonValue | null): AiSource[] {
  const result = AiSourceSchema.array().safeParse(value);
  return result.success ? result.data : [];
}

function parseConfirmations(value: Prisma.JsonValue | null): AiMutationConfirmation[] {
  const result = AiMutationConfirmationSchema.array().safeParse(value);
  return result.success ? result.data : [];
}

export async function resolveAiConversation(
  userId: string,
  conversationId: string | undefined,
  firstMessage: string,
): Promise<{ id: string; title: string }> {
  if (conversationId) {
    const existing = await prisma.aiConversation.findFirst({
      where: { id: conversationId, userId, deletedAt: null },
      select: { id: true, title: true },
    });
    if (!existing) throw new NotFoundError("Không tìm thấy cuộc hội thoại.");
    return existing;
  }

  return prisma.aiConversation.create({
    data: { userId, title: createConversationTitle(firstMessage) },
    select: { id: true, title: true },
  });
}

export async function appendAiMessage(conversationId: string, input: StoredMessageInput): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // Acquire the same conversation-row write lock as deletion BEFORE saving
    // content. A late provider response must never resurrect deleted text.
    const active = await tx.aiConversation.updateMany({
      where: { id: conversationId, deletedAt: null },
      data: { updatedAt: new Date() },
    });
    if (active.count !== 1) throw new NotFoundError("Cuộc hội thoại đã bị xóa; nội dung không được lưu.");
    await tx.aiMessage.create({
      data: {
        conversationId,
        role: input.role,
        content: input.content,
        requestId: input.requestId,
        domain: input.domain,
        intent: input.intent,
        status: input.status,
        provider: input.provider,
        sources: input.sources as Prisma.InputJsonValue | undefined,
        confirmations: input.confirmations as Prisma.InputJsonValue | undefined,
        groundedData: input.groundedData === undefined || input.groundedData === null
          ? undefined
          : input.groundedData as Prisma.InputJsonValue,
      },
    });
  });
}

export async function getRecentAiHistory(
  userId: string,
  conversationId: string,
): Promise<AiHistoryMessage[]> {
  const conversation = await prisma.aiConversation.findFirst({
    where: { id: conversationId, userId, deletedAt: null },
    select: {
      messages: {
        orderBy: { createdAt: "desc" },
        take: AI_HISTORY_CONTEXT_LIMIT,
        select: { id: true, role: true, content: true, domain: true, status: true, groundedData: true, sources: true },
      },
    },
  });
  if (!conversation) throw new NotFoundError("Không tìm thấy cuộc hội thoại.");

  return conversation.messages.reverse().map((message) => ({
    role: message.role === AiMessageRole.USER ? "user" : "assistant",
    content: message.content,
    id: message.id,
    domain: message.domain,
    status: message.status,
    groundedData: message.groundedData,
    sources: parseSources(message.sources),
  }));
}

export async function listAiConversations(userId: string): Promise<AiConversationSummary[]> {
  const conversations = await prisma.aiConversation.findMany({
    where: { userId, deletedAt: null },
    orderBy: { updatedAt: "desc" },
    take: MAX_CONVERSATIONS,
    select: {
      id: true,
      title: true,
      updatedAt: true,
      _count: { select: { messages: true } },
      messages: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { content: true },
      },
    },
  });

  return conversations.map((conversation) => AiConversationSummarySchema.parse({
    id: conversation.id,
    title: conversation.title,
    updatedAt: conversation.updatedAt.toISOString(),
    messageCount: conversation._count.messages,
    lastMessage: conversation.messages[0]?.content ?? null,
  }));
}

export async function getAiConversation(userId: string, conversationId: string): Promise<AiConversationDetail> {
  const conversation = await prisma.aiConversation.findFirst({
    where: { id: conversationId, userId, deletedAt: null },
    select: {
      id: true,
      title: true,
      messages: {
        orderBy: { createdAt: "asc" },
        take: MAX_VISIBLE_MESSAGES,
        select: {
          id: true,
          requestId: true,
          role: true,
          content: true,
          domain: true,
          status: true,
          sources: true,
          confirmations: true,
          createdAt: true,
          groundedData: true,
        },
      },
    },
  });
  if (!conversation) throw new NotFoundError("Không tìm thấy cuộc hội thoại.");

  const storedConfirmations = conversation.messages.flatMap((message) => parseConfirmations(message.confirmations));
  const requestIds = conversation.messages
    .map((message) => message.requestId)
    .filter((requestId): requestId is string => Boolean(requestId));
  const exportRows = requestIds.length > 0
    ? await prisma.aiExportFile.findMany({
      where: { userId, requestId: { in: requestIds } },
      select: { id: true, requestId: true, originalName: true, format: true, size: true },
    })
    : [];
  const exportsByRequestId = new Map<string, typeof exportRows>();
  for (const exported of exportRows) {
    const existing = exportsByRequestId.get(exported.requestId) ?? [];
    existing.push(exported);
    exportsByRequestId.set(exported.requestId, existing);
  }
  const currentConfirmationRows = storedConfirmations.length > 0
    ? await prisma.aiMutationConfirmation.findMany({
      where: { id: { in: storedConfirmations.map((item) => item.id) }, userId },
      select: { id: true, status: true, expiresAt: true },
    })
    : [];
  const currentConfirmations = new Map(currentConfirmationRows.map((item) => [item.id, item]));

  // Charts have no new DB column. Persist only their verified source/query in
  // groundedData and refresh on history load; revoked access never replays a
  // chart's old numbers. Older messages without visualization remain unchanged.
  const chartsByMessageId = new Map<string, AiChart[]>();
  const chartMessages = conversation.messages.filter((message) => {
    const data = message.groundedData;
    return data && typeof data === "object" && !Array.isArray(data) && "visualization" in data;
  });
  if (chartMessages.length > 0) {
    const subject = await buildPolicySubject(userId);
    const access = { ...subject, allowedDomains: deriveAllowedAiDomains(subject.role, subject.permissions) };
    for (const message of chartMessages) {
      try {
        const stored = message.groundedData as Record<string, Prisma.JsonValue>;
        const visualization = stored.visualization as { sourceMessageId?: string };
        if (!stored.queryPlan || typeof stored.queryPlan !== "object" || Array.isArray(stored.queryPlan)
          || !visualization?.sourceMessageId) continue;
        const fresh = await executeReadQueryPlan(stored.queryPlan as Record<string, unknown>, access);
        chartsByMessageId.set(message.id, [buildAiChart(fresh, visualization.sourceMessageId)]);
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        // Access/empty-result/unsupported errors remove the visual, not the
        // entire owned conversation. Do not fall back to stored chart values.
        chartsByMessageId.set(message.id, []);
      }
    }
  }

  // Refreshing charts/confirmations can take time. Do not return a previously
  // loaded snapshot if the owner deleted the conversation during that work.
  const stillActive = await prisma.aiConversation.findFirst({
    where: { id: conversationId, userId, deletedAt: null },
    select: { id: true },
  });
  if (!stillActive) throw new NotFoundError("Cuộc hội thoại đã bị xóa.");

  return AiConversationDetailSchema.parse({
    id: conversation.id,
    title: conversation.title,
    messages: conversation.messages.map((message) => ({
      id: message.id,
      role: message.role === AiMessageRole.USER ? "user" : "assistant",
      content: message.content,
      domain: message.domain,
      status: message.status,
      sources: parseSources(message.sources),
      confirmations: parseConfirmations(message.confirmations).map((item) => {
        const current = currentConfirmations.get(item.id);
        const status = current?.status === "PENDING" && current.expiresAt <= new Date()
          ? "expired"
          : current?.status.toLowerCase();
        return current
          ? {
            ...item,
            status: status as AiMutationConfirmation["status"],
            expiresAt: current.expiresAt.toISOString(),
          }
          : item;
      }),
      artifacts: (message.requestId ? exportsByRequestId.get(message.requestId) : undefined)?.map((item) => ({
        id: item.id,
        name: item.originalName,
        format: item.format,
        size: item.size,
        downloadUrl: `/api/ai/exports/${item.id}`,
      })) ?? [],
      createdAt: message.createdAt.toISOString(),
      charts: chartsByMessageId.get(message.id) ?? [],
      documents: readDocumentMetadata(message.groundedData),
    })),
  });
}

export async function deleteAiConversation(userId: string, conversationId: string): Promise<void> {
  const removed = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const result = await tx.aiConversation.updateMany({
      where: { id: conversationId, userId, deletedAt: null },
      data: { deletedAt: now, title: "Đã xóa hội thoại" },
    });
    if (result.count !== 1) throw new NotFoundError("Không tìm thấy cuộc hội thoại.");
    // Preserve the tombstone and business/audit evidence, but physically remove
    // message content, source snapshots, summaries, and their copied metadata.
    // Never touch ChatAttachment or its storage objects.
    const messages = await tx.aiMessage.deleteMany({ where: { conversationId } });
    const confirmations = await tx.aiMutationConfirmation.updateMany({
      where: { conversationId, userId, status: "PENDING" },
      data: { status: "CANCELLED", resolvedAt: now },
    });
    return { deletedMessageCount: messages.count, cancelledConfirmationCount: confirmations.count };
  });

  await audit({
    userId,
    action: "ai.conversation.delete",
    entityType: "AiConversation",
    entityId: conversationId,
    detail: JSON.stringify(removed),
  });
}
