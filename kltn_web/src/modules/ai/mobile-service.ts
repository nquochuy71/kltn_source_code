import { prisma } from "@/lib/db";
import { assertResourcePermission } from "@/lib/access-policy";
import { assertAiDomainAccess, type AiAccessContext } from "./permissions";
import { extractGroundedRecords } from "./grounded-response";
import { getAiReadResourceDefinition } from "./resource-registry";
import type { AiChatResponse, AiConversationDetail } from "./schema";

const PATHS: Record<string, { field: string; path: string }> = {
  customer: { field: "id", path: "/lookup/customers/" }, contract: { field: "id", path: "/lookup/contracts/" },
  task: { field: "id", path: "/tasks/" }, employee: { field: "id", path: "/employees/" },
  attendance: { field: "userId", path: "/employees/" }, leave_request: { field: "id", path: "/leave/" },
};

export function mobileAiRecordLinks(groundedData: unknown, access: AiAccessContext) {
  const records = extractGroundedRecords(groundedData);
  const route = records && PATHS[records.resource];
  const definition = records && getAiReadResourceDefinition(records.resource);
  if (!route || !records || !definition) return [];
  try { assertAiDomainAccess(access, definition.domain); assertResourcePermission(access, definition.policyResource, "read"); }
  catch { return []; }
  return records.results.slice(0, 20).flatMap((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const row = value as Record<string, unknown>;
    const id = row[route.field];
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return [];
    const label = row.name ?? row.employeeName ?? row.title ?? row.contractCode ?? "Xem chi tiết";
    return [{ label: String(label).slice(0, 200), href: `${route.path}${id}` }];
  });
}

function mobileMessage<T extends Pick<AiConversationDetail["messages"][number], "content" | "artifacts" | "confirmations">>(message: T) {
  return { ...message, confirmations: [], artifacts: message.artifacts.map(({ id, name, format, size }) => ({ id, name, format, size })) };
}

export async function mobileAiConversation(detail: AiConversationDetail, access: AiAccessContext) {
  const rows = await prisma.aiMessage.findMany({ where: { conversationId: detail.id, conversation: { userId: access.userId, deletedAt: null }, role: "ASSISTANT" },
    select: { id: true, groundedData: true }, orderBy: { createdAt: "asc" }, take: 200 });
  const byId = new Map(rows.map((row) => [row.id, row.groundedData]));
  return { ...detail, messages: detail.messages.map((message) => ({ ...mobileMessage(message), links: mobileAiRecordLinks(byId.get(message.id), access) })) };
}

export async function mobileAiAnswer(answer: AiChatResponse, access: AiAccessContext) {
  const row = answer.conversationId ? await prisma.aiMessage.findFirst({ where: { conversationId: answer.conversationId, requestId: answer.requestId,
    role: "ASSISTANT", conversation: { userId: access.userId, deletedAt: null } }, select: { groundedData: true } }) : null;
  const { answer: content, ...rest } = answer;
  return { ...mobileMessage({ ...rest, content }), links: mobileAiRecordLinks(row?.groundedData, access) };
}
