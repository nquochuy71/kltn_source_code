import "server-only";

import {
  AiMutationAction,
  AiMutationResource,
  AiMutationStatus,
  Prisma,
} from "@prisma/client";
import { z } from "zod";
import type { Actor } from "@/lib/actor";
import { assertResourcePermission, type PolicyAction } from "@/lib/access-policy";
import { prisma } from "@/lib/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import {
  dryRunDashboardWidgets,
  normalizeDashboardFilters,
  normalizeDashboardWidgets,
  preserveDashboardWidgetOptions,
  validateDynamicDashboardInput,
} from "@/modules/dashboard/dashboard-service";
import { tableFilterDefinitions } from "@/modules/dashboard/table-capabilities";
import { usesEmployeePerformance } from "@/modules/dashboard/employee-performance";
import {
  DashboardFiltersSchema,
  DashboardWidgetsSchema,
  type DashboardFilterDefinition,
  type DashboardWidget,
} from "@/modules/dashboard/widget-schema";
import { assertAiDomainAccess, buildAiAccessContext, type AiAccessContext } from "./permissions";
import {
  AI_MUTATION_RESOURCE_NAMES,
  getAiMutationResourceDefinition,
  type AiMutationResourceName,
} from "./resource-registry";
import type { AiMutationConfirmation } from "./schema";

const CONFIRMATION_TTL_MS = 10 * 60 * 1_000;

/** Match history append/delete lock ordering: lock the owned conversation before
 * writing a confirmation or executing its business mutation. A late model
 * response must never prepare/confirm an operation after the chat was deleted. */
async function lockActiveMutationConversation(
  tx: Prisma.TransactionClient,
  userId: string,
  conversationId: string,
): Promise<void> {
  const active = await tx.aiConversation.updateMany({
    where: { id: conversationId, userId, deletedAt: null },
    data: { updatedAt: new Date() },
  });
  if (active.count !== 1) throw new NotFoundError("Không tìm thấy cuộc hội thoại.");
}

export const PrepareAiMutationSchema = z.object({
  resource: z.enum(AI_MUTATION_RESOURCE_NAMES),
  action: z.enum(["create", "update"]),
  targetId: z.string().trim().min(1).max(500).optional(),
  title: z.string().trim().max(500).optional(),
  description: z.string().trim().max(2_000).nullable().optional(),
  domain: z.string().trim().max(50).optional(),
  widgets: DashboardWidgetsSchema.optional(),
  filters: DashboardFiltersSchema.optional(),
}).strict().superRefine((value, context) => {
  if (value.action === "update" && !value.targetId) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Cần ID hoặc slug Dashboard khi cập nhật.", path: ["targetId"] });
  }
});

export const ResolveAiMutationSchema = z.object({
  decision: z.enum(["confirm", "cancel"]),
});

type PreparedMutation = z.infer<typeof PrepareAiMutationSchema>;

type DashboardMutationPayload = {
  title: string;
  slug: string;
  description: string | null;
  domain: string;
  widgets: DashboardWidget[];
  filters: DashboardFilterDefinition[];
  expectedUpdatedAt?: string;
};

type PreparedMutationData = {
  payload: DashboardMutationPayload;
  targetId: string | null;
  summary: string;
};

function mutationAction(action: "create" | "update") {
  return action.toUpperCase() as AiMutationAction;
}

function toPolicyAction(action: AiMutationAction): PolicyAction {
  return action.toLowerCase() as PolicyAction;
}

function confirmationView(record: {
  id: string;
  resource: AiMutationResource;
  action: AiMutationAction;
  summary: string;
  status: AiMutationStatus;
  expiresAt: Date;
}): AiMutationConfirmation {
  return {
    id: record.id,
    resource: record.resource.toLowerCase() as AiMutationConfirmation["resource"],
    action: record.action.toLowerCase() as AiMutationConfirmation["action"],
    summary: record.summary,
    status: record.status.toLowerCase() as AiMutationConfirmation["status"],
    expiresAt: record.expiresAt.toISOString(),
  };
}

function describeDashboardTableChanges(widgets: DashboardWidget[], previous: DashboardWidget[] = []): string {
  return widgets.flatMap((widget) => {
    const old = previous.find((item) => item.id === widget.id);
    if (widget.type !== "table") {
      const changes: string[] = [];
      if (old?.displayConfig.drillDown !== widget.displayConfig.drillDown) changes.push(`${widget.displayConfig.drillDown ? "bật" : "tắt"} xem chi tiết`);
      if (widget.type === "metric") {
        for (const [key, label] of [["comparison", "so sánh"], ["trend", "xu hướng"]] as const) {
          if (old?.type !== "metric" || JSON.stringify(old.displayConfig[key]) !== JSON.stringify(widget.displayConfig[key])) changes.push(`${widget.displayConfig[key] ? "bật" : "tắt"} ${label}`);
        }
      }
      if (old && old.type !== widget.type) changes.push(`đổi loại thành ${widget.type}`);
      return changes.length ? [`Widget “${widget.title}”: ${changes.join("; ")}.`] : [];
    }
    const options = [
      ["pagination", "phân trang"], ["sorting", "sắp xếp"], ["exportExcel", "xuất Excel"],
      ["exportPdf", "xuất PDF"], ["columnPicker", "tùy chỉnh cột"],
    ] as const;
    const changes = options.filter(([key]) => old?.type !== "table" || old.displayConfig[key] !== widget.displayConfig[key])
      .map(([key, label]) => `${widget.displayConfig[key] ? "bật" : "tắt"} ${label}`);
    if (old?.type !== "table" || JSON.stringify(old.displayConfig.columns) !== JSON.stringify(widget.displayConfig.columns)) {
      changes.push(`cột: ${widget.displayConfig.columns.filter((column) => !column.hidden).map((column) => column.header).join(", ")}`);
    }
    if (old?.type !== "table" || JSON.stringify(old.displayConfig.filters) !== JSON.stringify(widget.displayConfig.filters)) {
      const labels = tableFilterDefinitions({ queryPlan: { resource: widget.queryPlan.resource }, displayConfig: { filters: widget.displayConfig.filters } }).map((control) => control.label);
      changes.push(labels.length ? `bộ lọc: ${labels.join(", ")}` : "tắt bộ lọc");
    }
    return changes.length ? [`Bảng “${widget.title}”: ${changes.join("; ")}.`] : [];
  }).join(" ");
}

async function prepareDashboardMutation(
  input: PreparedMutation,
  access: AiAccessContext,
): Promise<{ payload: DashboardMutationPayload; targetId: string | null; summary: string }> {
  if (access.role !== "CEO") {
    throw new ValidationError("Chỉ Quản trị viên được phép tạo hoặc sửa Dashboard bằng AI.");
  }

  if (input.action === "create") {
    if (!input.title || !input.domain || !input.widgets) {
      throw new ValidationError("Dashboard mới cần đủ title, domain và widgets đúng hợp đồng.");
    }
    const validated = await validateDynamicDashboardInput({
      title: input.title,
      description: input.description ?? undefined,
      domain: input.domain,
      widgets: input.widgets,
      filters: input.filters,
    });
    await dryRunDashboardWidgets(validated.widgets, access);
    return {
      payload: {
        title: validated.title,
        slug: validated.slug,
        description: input.description ?? null,
        domain: validated.domain,
        widgets: validated.widgets,
        filters: validated.filters,
      },
      targetId: null,
      summary: `Tạo Dashboard “${validated.title}” gồm ${validated.widgets.length} widget QueryPlan. ${describeDashboardTableChanges(validated.widgets)}`.trim(),
    };
  }

  if (
    input.title === undefined &&
    input.description === undefined &&
    input.domain === undefined &&
    input.widgets === undefined &&
    input.filters === undefined
  ) {
    throw new ValidationError("Chưa có nội dung nào cần cập nhật cho Dashboard.");
  }

  const current = await prisma.aiDynamicDashboard.findFirst({
    where: {
      OR: [
        { id: input.targetId! },
        { slug: input.targetId! },
        { title: { equals: input.targetId!, mode: "insensitive" } },
      ],
    },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      slug: true,
      title: true,
      description: true,
      domain: true,
      widgets: true,
      filters: true,
      updatedAt: true,
    },
  });
  if (!current) throw new NotFoundError("Không tìm thấy Dashboard cần cập nhật.");

  if (usesEmployeePerformance(current) && (input.widgets !== undefined || input.filters !== undefined || input.domain !== undefined)) {
    throw new ForbiddenError("Cấu hình báo cáo hiệu suất được quản lý trong ứng dụng. Mở Dashboard để chọn kỳ và nhân viên.");
  }

  const currentWidgets = normalizeDashboardWidgets(current.widgets);
  const currentFilters = normalizeDashboardFilters(current.filters);
  const nextDescription = input.description === undefined
    ? current.description
    : input.description;
  const validated = await validateDynamicDashboardInput({
    title: input.title ?? current.title,
    slug: current.slug,
    description: nextDescription ?? undefined,
    domain: input.domain ?? current.domain,
    widgets: input.widgets ? preserveDashboardWidgetOptions(input.widgets, currentWidgets) : currentWidgets,
    filters: input.filters ?? currentFilters,
  });
  await dryRunDashboardWidgets(validated.widgets, access);
  return {
    payload: {
      title: validated.title,
      slug: current.slug,
      description: nextDescription,
      domain: validated.domain,
      widgets: validated.widgets,
      filters: validated.filters,
      expectedUpdatedAt: current.updatedAt.toISOString(),
    },
    targetId: current.id,
    summary: `Cập nhật Dashboard “${current.title}” với ${validated.widgets.length} widget QueryPlan. ${describeDashboardTableChanges(validated.widgets, currentWidgets)}`.trim(),
  };
}

async function validateAndPrepareAiMutation(
  rawInput: Record<string, unknown>,
  access: AiAccessContext,
) {
  const parsed = PrepareAiMutationSchema.safeParse(rawInput);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.length ? ` tại [${issue.path.join(".")}]` : "";
    throw new ValidationError(
      `${issue?.message ?? "Yêu cầu thay đổi dữ liệu không hợp lệ."}${path}`,
    );
  }
  const input = parsed.data;
  const definition = getAiMutationResourceDefinition(input.resource);
  assertAiDomainAccess(access, definition.domain);
  assertResourcePermission(access, definition.policyResource, input.action);

  const prepared: PreparedMutationData = await prepareDashboardMutation(input, access);

  return { input, definition, prepared };
}

async function createPendingMutationConfirmation(
  input: PreparedMutation,
  definition: ReturnType<typeof getAiMutationResourceDefinition>,
  prepared: PreparedMutationData,
  access: AiAccessContext,
  conversationId: string,
): Promise<AiMutationConfirmation> {
  const record = await prisma.$transaction(async (tx) => {
    await lockActiveMutationConversation(tx, access.userId, conversationId);
    return tx.aiMutationConfirmation.create({
      data: {
        userId: access.userId,
        conversationId,
        resource: definition.persistenceResource,
        action: mutationAction(input.action),
        targetId: prepared.targetId,
        payload: prepared.payload as Prisma.InputJsonValue,
        summary: prepared.summary,
        expiresAt: new Date(Date.now() + CONFIRMATION_TTL_MS),
      },
    });
  });

  return confirmationView(record);
}

export async function prepareAiMutation(
  rawInput: Record<string, unknown>,
  access: AiAccessContext,
  conversationId: string,
): Promise<{ requiresConfirmation: true; confirmation: AiMutationConfirmation }> {
  const { input, definition, prepared } = await validateAndPrepareAiMutation(rawInput, access);
  const confirmation = await createPendingMutationConfirmation(
    input,
    definition,
    prepared,
    access,
    conversationId,
  );

  return { requiresConfirmation: true, confirmation };
}

async function recheckTargetScope(
  confirmation: { resource: AiMutationResource; action: AiMutationAction; targetId: string | null },
  access: AiAccessContext,
): Promise<void> {
  if (access.role !== "CEO") throw new ValidationError("Chỉ Quản trị viên được quản lý Dashboard.");
  if (confirmation.action === AiMutationAction.CREATE) return;
  if (!confirmation.targetId) throw new ValidationError("Yêu cầu xác nhận thiếu đối tượng cần thay đổi.");

  if (confirmation.resource === AiMutationResource.DASHBOARD) {
    const target = await prisma.aiDynamicDashboard.findUnique({
      where: { id: confirmation.targetId },
      select: { id: true },
    });
    if (!target) throw new NotFoundError("Dashboard không còn tồn tại.");
    return;
  }

}

async function executeConfirmedMutation(
  tx: Prisma.TransactionClient,
  confirmation: {
    id: string;
    userId: string;
    resource: AiMutationResource;
    action: AiMutationAction;
    targetId: string | null;
    payload: Prisma.JsonValue;
    summary: string;
  },
): Promise<{ entityId: string; message: string }> {
  if (confirmation.resource === AiMutationResource.DASHBOARD) {
    const payload = confirmation.payload as unknown as DashboardMutationPayload;
    if (confirmation.action === AiMutationAction.UPDATE) {
      const updated = await tx.aiDynamicDashboard.updateMany({
        where: {
          id: confirmation.targetId!,
          ...(payload.expectedUpdatedAt ? { updatedAt: new Date(payload.expectedUpdatedAt) } : {}),
        },
        data: {
          title: payload.title,
          description: payload.description,
          domain: payload.domain,
          widgets: payload.widgets as unknown as Prisma.InputJsonValue,
          filters: payload.filters as unknown as Prisma.InputJsonValue,
        },
      });
      if (updated.count !== 1) {
        throw new ConflictError("Dashboard đã được thay đổi sau khi AI chuẩn bị bản sửa. Hãy yêu cầu AI đọc lại và cập nhật lại.");
      }
      return {
        entityId: confirmation.targetId!,
        message: `Đã cập nhật Dashboard “${payload.title}”. Xem tại /dashboards/${payload.slug}.`,
      };
    }
    let finalSlug = payload.slug;
    let counter = 1;
    while (await tx.aiDynamicDashboard.findUnique({ where: { slug: finalSlug }, select: { id: true } })) {
      finalSlug = `${payload.slug}-${counter++}`;
    }
    const dashboard = await tx.aiDynamicDashboard.create({
      data: {
        slug: finalSlug,
        title: payload.title,
        description: payload.description,
        domain: payload.domain,
        layout: { columns: 12, gap: 4 },
        widgets: payload.widgets as unknown as Prisma.InputJsonValue,
        filters: payload.filters as unknown as Prisma.InputJsonValue,
        isPublished: true,
        createdBy: confirmation.userId,
      },
    });
    return {
      entityId: dashboard.id,
      message: `Đã tạo Dashboard “${dashboard.title}”. Xem tại /dashboards/${dashboard.slug}.`,
    };
  }
  throw new ValidationError("Thao tác AI không còn được hỗ trợ.");
}

export async function resolveAiMutation(
  actor: Actor,
  confirmationId: string,
  decision: "confirm" | "cancel",
): Promise<{ confirmation: AiMutationConfirmation; message: string }> {
  const access = await buildAiAccessContext(actor);
  const confirmation = await prisma.aiMutationConfirmation.findFirst({
    where: {
      id: confirmationId,
      userId: access.userId,
      conversation: { userId: access.userId, deletedAt: null },
    },
  });
  if (!confirmation) throw new NotFoundError("Không tìm thấy yêu cầu xác nhận.");
  if (confirmation.resource === AiMutationResource.DYNAMIC_TOOL) {
    throw new ValidationError("Chức năng Dynamic Tools đã được gỡ. Yêu cầu cũ không còn thực hiện được.");
  }
  if (confirmation.resource !== AiMutationResource.DASHBOARD) {
    throw new ValidationError("Chức năng thay đổi khách hàng và công việc qua AI đã được gỡ. Yêu cầu cũ không còn thực hiện được.");
  }
  if (confirmation.action !== AiMutationAction.CREATE && confirmation.action !== AiMutationAction.UPDATE) {
    throw new ValidationError("Dashboard AI chỉ hỗ trợ tạo mới hoặc cập nhật.");
  }
  if (confirmation.status !== AiMutationStatus.PENDING) {
    throw new ConflictError("Yêu cầu này đã được xử lý trước đó.");
  }
  if (confirmation.expiresAt <= new Date()) {
    await prisma.aiMutationConfirmation.updateMany({
      where: { id: confirmation.id, status: AiMutationStatus.PENDING },
      data: { status: AiMutationStatus.EXPIRED, resolvedAt: new Date() },
    });
    throw new ValidationError("Yêu cầu xác nhận đã hết hạn. Hãy yêu cầu AI chuẩn bị lại thao tác.");
  }

  if (decision === "cancel") {
    await prisma.$transaction(async (tx) => {
      await lockActiveMutationConversation(tx, access.userId, confirmation.conversationId);
      const cancelled = await tx.aiMutationConfirmation.updateMany({
        where: { id: confirmation.id, userId: access.userId, status: AiMutationStatus.PENDING },
        data: { status: AiMutationStatus.CANCELLED, resolvedAt: new Date() },
      });
      if (cancelled.count !== 1) throw new ConflictError("Yêu cầu này đã được xử lý trước đó.");
      await tx.auditLog.create({
        data: {
          userId: access.userId,
          action: "ai.mutation.cancel",
          entityType: "AiMutationConfirmation",
          entityId: confirmation.id,
          detail: confirmation.summary,
        },
      });
    });
    const resolved = await prisma.aiMutationConfirmation.findUniqueOrThrow({ where: { id: confirmation.id } });
    return { confirmation: confirmationView(resolved), message: "Đã hủy thao tác. Dữ liệu không bị thay đổi." };
  }

  const resource = confirmation.resource.toLowerCase() as AiMutationResourceName;
  const definition = getAiMutationResourceDefinition(resource);
  assertAiDomainAccess(access, definition.domain);
  assertResourcePermission(access, definition.policyResource, toPolicyAction(confirmation.action));
  await recheckTargetScope(confirmation, access);

  const result = await prisma.$transaction(async (tx) => {
    await lockActiveMutationConversation(tx, access.userId, confirmation.conversationId);
    const claimed = await tx.aiMutationConfirmation.updateMany({
      where: {
        id: confirmation.id,
        userId: access.userId,
        status: AiMutationStatus.PENDING,
        expiresAt: { gt: new Date() },
      },
      data: { status: AiMutationStatus.CONFIRMED, resolvedAt: new Date() },
    });
    if (claimed.count !== 1) throw new ConflictError("Yêu cầu này đã được xử lý hoặc đã hết hạn.");

    const mutationResult = await executeConfirmedMutation(tx, confirmation);
    await tx.auditLog.create({
      data: {
        userId: access.userId,
        action: `ai.${resource}.${confirmation.action.toLowerCase()}`,
        entityType: definition.entityType,
        entityId: mutationResult.entityId,
        detail: JSON.stringify({ confirmationId: confirmation.id, summary: confirmation.summary }),
      },
    });
    return mutationResult;
  });

  const resolved = await prisma.aiMutationConfirmation.findUniqueOrThrow({ where: { id: confirmation.id } });
  return { confirmation: confirmationView(resolved), message: result.message };
}
