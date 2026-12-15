import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { serializeAuditDetail, type AuditDetailPayload } from "@/lib/audit-catalog";
import { isIP } from "node:net";

const activityActions = new Set([
  "tasks.adhoc.create",
  "ops.startTask", "ops.pauseTask", "ops.resumeTask", "ops.waitForDocs", "ops.docsReceived",
  "ops.markStuck", "ops.resolveStuck", "ops.escalateStuck", "ops.completeTask", "ops.completeTask.redo",
  "ops.submitTaskForReview", "ops.approveGateTask", "ops.revertTask", "ops.toggleChecklist",
  "task.assign_executor", "task.assign_all_steps", "task.upload_deliverable", "ops.parentStatus",
  "tasks.handoverToCustomer",
]);

export type AuditInput<Detail = string> = {
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  detail?: Detail | null;
  ipAddress?: string | null;
  activity?: { note?: string | null; deliverableIds: string[] };
};

export function audit(input: AuditInput<string | AuditDetailPayload>, tx?: Prisma.TransactionClient): Promise<void>;
export function audit(input: AuditInput, tx?: Prisma.TransactionClient): Promise<void>;
export async function audit(input: AuditInput<string | AuditDetailPayload>, tx?: Prisma.TransactionClient): Promise<void> {
  const detail = input.detail;
  const serialized = typeof detail === "object" && detail !== null ? serializeAuditDetail(input.action, detail) : detail ?? null;
  const write = async (db: Prisma.TransactionClient) => {
    await db.auditLog.create({
      data: {
        userId: input.userId ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        detail: serialized,
        ipAddress: input.ipAddress && isIP(input.ipAddress) ? input.ipAddress : null,
      },
    });
    if (input.entityType === "Task" && input.entityId && activityActions.has(input.action)) {
      await db.taskActivityLog.create({ data: {
        taskId: input.entityId, actorId: input.userId ?? null, actionType: input.action, detail: input.activity ? JSON.stringify(input.activity) : serialized,
      } });
    }
  };
  if (tx) await write(tx);
  else if (input.entityType === "Task" && activityActions.has(input.action)) await prisma.$transaction(write);
  else await write(prisma);
}

export async function auditBestEffort(input: AuditInput<string | AuditDetailPayload>) {
  try {
    await audit(input);
  } catch {
    console.error("[audit] Failed to persist event", input.action);
  }
}

export function trustedAuditIp(headers: Headers) {
  // Enable only when the ingress overwrites this header and blocks direct access.
  const header = process.env.AUDIT_TRUSTED_IP_HEADER;
  if (!header || !/^[a-z0-9-]+$/i.test(header)) return null;
  const value = headers.get(header)?.trim();
  return value && isIP(value) ? value : null;
}

export async function auditAuth(channel: "web" | "mobile", outcome: "success" | "failed" | "logout",
  options: { userId?: string; reason?: string; headers?: Headers } = {}) {
  const action = outcome === "logout" ? "auth.logout" : `auth.login.${outcome}`;
  try {
    await audit({
      action, entityType: "User", entityId: options.userId, userId: options.userId,
      ipAddress: options.headers ? trustedAuditIp(options.headers) : null,
      detail: { meta: { channel, ...(options.reason ? { reason: options.reason } : {}) } },
    });
  } catch {
    console.error("[audit] Failed to persist authentication event", action, channel);
  }
}
