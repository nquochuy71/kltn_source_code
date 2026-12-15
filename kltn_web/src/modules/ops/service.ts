import { readTaskActivity } from "./task-activity";
import { contractDate, documentEnd, documentStart } from "@/modules/contract/lifecycle";
import { assertServicesCovered, loadServiceContractCoverage } from "@/modules/contract/service-coverage";
import { lockCustomerLifecycle } from "@/modules/crm/status-history";
import "server-only";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { canEditCustomer, hasEffectivePermission, getSubordinateUserIds } from "@/lib/rbac";
import { ForbiddenError, ValidationError, NotFoundError, ConflictError } from "@/lib/errors";
import { notify } from "@/lib/push";
import type { Actor } from "@/lib/actor";
import { TaskStatus, ServiceStatus, type Prisma } from "@prisma/client";
import {
  getGateConfig,
  getGateTemplateIds,
  isGateEnabledForCategory,
  getStageEnforceGateMap,
  getStagesEnforceGateByCategories,
} from "./gate-config";
import { computeGateDone, phaseGateLocked, deriveParentStatus, isStepComplete, isAdHocStepLocked, findAdHocBlockingStep } from "./parent-status";
import { sessionHours, applyCap } from "./work-time";
import { ADHOC_GROUP, ADHOC_JOB, ADHOC_STEP, completesByQcSubmission, usesAutomaticTaskStatus } from "../tasks/kind";
import { compareSopTasks } from "./sort-util";

import { isStageTemplateApplicable, isSopTemplateEnabled } from "./sop-schedule";
import { findMissingSop, periodLockKey } from "./manager-dashboard/missing-sop";
export { appliesToCycle, isTemplateApplicableForPeriod, normalizeCycle } from "./sop-schedule";

const PARENT_JOB_TYPE = "CATEGORY_JOB";

/// period "YYYY-MM" → {y: year, m: month}. Ném lỗi nếu sai định dạng.
export function parsePeriod(period: string): { y: number; m: number } {
  const mt = period.match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  if (!mt) throw new ValidationError("Kỳ phải có dạng YYYY-MM");
  return { y: Number(mt[1]), m: Number(mt[2]) };
}

/// Mốc đầu tháng (UTC 00:00) của kỳ "YYYY-MM".
export function periodMonthStartUTC(period: string): Date {
  const { y, m } = parsePeriod(period);
  return new Date(Date.UTC(y, m - 1, 1));
}

/// Kiểm tra KH có được sinh việc cho kỳ này không
export function servicedForPeriod(status: ServiceStatus, statusEffectiveAt: Date | null, period: string): boolean {
  if (status === "ACTIVE") return true;
  if (status === "PAUSED" || status === "CHURNED" || status === "DISSOLVED") {
    return statusEffectiveAt != null && statusEffectiveAt.getTime() > periodMonthStartUTC(period).getTime();
  }
  return false;
}

/// Hạn nộp dự kiến dựa trên Giai đoạn
function dueForStage(period: string, stageOrder: number): Date {
  const { y, m } = parsePeriod(period);
  const day = stageOrder <= 1 ? 15 : stageOrder === 2 ? 18 : 20;
  // Tháng tiếp theo để thực hiện nộp tờ khai của kỳ trước
  return new Date(Date.UTC(y, m, day));
}

/// Tính hạn chót động dựa trên cấu hình template hoặc fallback về stageOrder mặc định
async function calculateTaskDueDate(
  period: string,
  stageOrder: number,
  customerId: string,
  categoryId: string,
  template: { deadlineOffset: number | null; deadlineBase: string | null } | null,
  customerServiceId?: string | null,
  db: Prisma.TransactionClient = prisma,
): Promise<Date> {
  if (template && template.deadlineOffset !== null) {
    let baseDate: Date | null = null;
    const periodStart = periodMonthStartUTC(period);

    if (template.deadlineBase === "SERVICE_START" || template.deadlineBase === "CONTRACT_START") {
      const service = customerServiceId
        ? await db.customerService.findUnique({
            where: { id: customerServiceId },
            select: { startDate: true },
          })
        : await db.customerService.findFirst({
            where: {
              customerId,
              serviceCatalog: {
                taskCategoryId: categoryId,
              },
              active: true,
            },
            select: { startDate: true },
          });
      if (service?.startDate) {
        baseDate = new Date(service.startDate);
      } else {
        const contract = await db.contract.findFirst({
          where: {
            customerId,
            status: "ACTIVE",
            deletedAt: null,
          },
          orderBy: { effectiveAt: "desc" },
          select: { effectiveAt: true, serviceStartAt: true },
        });
        const contractStart = contract?.effectiveAt ?? contract?.serviceStartAt;
        if (contractStart) {
          baseDate = new Date(contractStart);
        }
      }
    }

    if (!baseDate) {
      baseDate = periodStart;
    }

    const dueTime = baseDate.getTime() + template.deadlineOffset * 24 * 60 * 60 * 1000;
    return new Date(dueTime);
  }

  return dueForStage(period, stageOrder);
}

interface EnabledTemplateResult {
  t: {
    id: string;
    code: string;
    name: string;
    groupCode: string;
    stageId: string;
    categoryId: string;
    isGate: boolean;
    isRequiredDefault: boolean;
    appliesWhen: string;
    deadlineOffset: number | null;
    deadlineBase: string | null;
    performerRole: string | null;
    requiresReview: boolean;
    prerequisiteId: string | null;
    frequencyOverride?: string | null;
    yearlyMonth?: number | null;
  };
  enabled: boolean;
  benchmark: number;
  frequency: string | null;
}

/// Danh sách template ĐANG BẬT cho 1 KH thuộc 1 Danh mục dịch vụ
/// disabledTemplateIds: danh sách template bị tắt tại cấp dịch vụ
async function enabledTemplatesFor(
  customerId: string,
  categoryId: string,
  billingCycle: string | null,
  disabledTemplateIds: string[] = [],
  db: Prisma.TransactionClient = prisma,
): Promise<EnabledTemplateResult[]> {
  const [templates, configs] = await Promise.all([
    db.taskTemplate.findMany({
      where: { categoryId, active: true },
      orderBy: { sortOrder: "asc" },
    }),
    db.clientTaskConfig.findMany({
      where: { customerId, template: { categoryId } },
      select: { templateId: true, isEnabled: true, customBenchmarkHours: true, frequency: true },
    }),
  ]);

  const cfg = new Map(configs.map((c) => [c.templateId, c]));

  return templates
    .map((t) => {
      const c = cfg.get(t.id);
      const enabled = isSopTemplateEnabled(t.appliesWhen, billingCycle, c?.isEnabled);
      return {
        t,
        enabled,
        benchmark: c?.customBenchmarkHours ?? t.benchmarkHours,
        frequency: c?.frequency ?? null,
      };
    })
    .filter((x) => x.enabled && !disabledTemplateIds.includes(x.t.id));
}

/// Phân công người thực hiện dựa trên vai trò cấu hình trong template (ACCOUNTANT/REVIEWER/MANAGER) hoặc nhóm nghiệp vụ (AC/KS/TA/RS...)
function performerOf(
  t: { groupCode: string; performerRole: string | null },
  c: { assigneeId: string | null; managerId: string | null }
): string | null {
  const role = t.performerRole || t.groupCode;
  if (["KS", "RS", "REVIEWER", "MANAGER"].includes(role)) {
    return c.managerId ?? c.assigneeId;
  }
  return c.assigneeId;
}

/// Đảm bảo nạp đầy đủ các Giai đoạn động & Đầu việc chuẩn tương ứng cho parentTask
async function ensureAllStages(
  parentId: string,
  c: { id: string; assigneeId: string | null; managerId: string | null; executorId?: string | null },
  billingCycle: string,
  period: string,
  categoryId: string,
  customAssignments?: { managerId?: string | null; assigneeId?: string | null; executorId?: string | null },
  disabledStageIds: string[] = [],
  disabledTemplateIds: string[] = [],
  customerServiceId?: string | null,
  db: Prisma.TransactionClient = prisma,
): Promise<number> {
  const stages = await db.taskStage.findMany({
    where: { categoryId, active: true },
    orderBy: { order: "asc" },
  });

  const customer = await db.customer.findUnique({
    where: { id: c.id },
    select: { taxPeriod: true },
  });

  const { m } = parsePeriod(period);
  let createdCount = 0;

  const managerId = customAssignments?.managerId !== undefined ? customAssignments.managerId : c.managerId;
  const assigneeId = customAssignments?.assigneeId !== undefined ? customAssignments.assigneeId : c.assigneeId;
  const executorId = customAssignments?.executorId !== undefined ? customAssignments.executorId : (c.executorId ?? null);

  for (const stage of stages) {
    // Bỏ qua giai đoạn bị tắt tại cấp dịch vụ
    if (disabledStageIds.includes(stage.id)) continue;

    // Kiểm tra xem đã sinh việc cho giai đoạn này dưới parentTask chưa
    const existingCount = await db.task.count({
      where: { parentTaskId: parentId, stageId: stage.id, deletedAt: null },
    });
    if (existingCount > 0) continue;

    const enabledTemplates = await enabledTemplatesFor(c.id, categoryId, billingCycle, disabledTemplateIds, db);
    const stageTemplates = enabledTemplates.filter((x) => x.t.stageId === stage.id);

    const taskRowsPromises = stageTemplates
      .map(async (x) => {
        // Thứ tự ưu tiên tần suất: ClientTaskConfig -> TaskTemplate -> TaskStage -> CustomerService -> THANG
        const isApplicable = isStageTemplateApplicable(x.t, x.frequency, stage.frequency, billingCycle, m, customer?.taxPeriod);
        if (!isApplicable) {
          return null;
        }

        const dueAt = await calculateTaskDueDate(period, stage.order, c.id, categoryId, x.t, customerServiceId, db);

        const sopSnapshot = {
          id: x.t.id,
          code: x.t.code,
          name: x.t.name,
          groupCode: x.t.groupCode,
          stageId: stage.id,
          categoryId,
          phase: stage.order,
          isGate: x.t.isGate,
          requiresReview: x.t.requiresReview,
          prerequisiteId: x.t.prerequisiteId,
          benchmarkHours: x.benchmark,
          appliesWhen: x.t.appliesWhen,
        };

        return {
          customerId: c.id,
          customerServiceId: customerServiceId ?? null,
          parentTaskId: parentId,
          categoryId,
          stageId: stage.id,
          templateId: x.t.id,
          templateCode: x.t.code,
          title: `${x.t.code} - ${x.t.name}`,
          groupCode: x.t.groupCode,
          phase: stage.order,
          benchmarkHours: x.benchmark,
          isGate: x.t.isGate,
          requiresReview: x.t.requiresReview,
          prerequisiteTemplateId: x.t.prerequisiteId,
          sopSnapshot,
          period,
          status: TaskStatus.TODO,
          dueAt,
          assigneeId,
          managerId: managerId,
          executorId: executorId ?? performerOf(x.t, { managerId, assigneeId }),
        };
      });

    const taskRows = (await Promise.all(taskRowsPromises))
      .filter((r): r is NonNullable<typeof r> => r !== null);

    if (taskRows.length > 0) {
      const createdTasks = await db.task.createManyAndReturn({
        data: taskRows,
        skipDuplicates: true,
        select: { id: true, templateId: true, customerId: true },
      });
      createdCount += createdTasks.length;

      for (const ct of createdTasks) {
        if (!ct.templateId) continue;
        const templateChecklists = await db.taskTemplateChecklist.findMany({
          where: { templateId: ct.templateId },
          orderBy: { order: "asc" },
        });

        if (templateChecklists.length > 0) {
          await db.taskChecklistItem.createMany({
            data: templateChecklists.map((tc) => ({
              taskId: ct.id,
              title: tc.title,
              isRequired: tc.isRequired,
              order: tc.order,
              customerId: ct.customerId,
            })),
          });
        }
      }
    }
  }

  return createdCount;
}

export type CustomerServiceForGenerator = {
  id: string;
  customerId: string;
  billingCycle: string;
  managerId?: string | null;
  assigneeId?: string | null;
  executorId?: string | null;
  serviceCatalog: {
    name?: string;
    taskCategoryId: string | null;
    disabledStageIds?: string[];
    disabledTemplateIds?: string[];
  };
};

export async function generateJobForCustomer(
  customerServiceInput: string | CustomerServiceForGenerator,
  period: string,
  _actor: Actor,
  customAssignments?: { managerId?: string | null; assigneeId?: string | null; executorId?: string | null },
  disabledStageIds: string[] = [],
  disabledTemplateIds: string[] = [],
  dashboardScope?: { ids: string[] | null },
): Promise<number> {
  void _actor;
  const { y, m } = parsePeriod(period);
  const id = typeof customerServiceInput === "string" ? customerServiceInput : customerServiceInput.id;
  const reference = await prisma.customerService.findUnique({ where: { id }, select: { customerId: true } });
  if (!reference) throw new NotFoundError("Không tìm thấy dịch vụ của khách hàng");
  return prisma.$transaction(async (tx) => {
    await lockCustomerLifecycle(tx, reference.customerId);
    const cs = await tx.customerService.findUnique({ where: { id }, include: { serviceCatalog: true } });
    if (!cs) throw new NotFoundError("Không tìm thấy dịch vụ của khách hàng");
    if (!cs.serviceCatalog.taskCategoryId) {
      throw new ValidationError("Dịch vụ chưa được cấu hình danh mục quy trình");
    }
    if (dashboardScope) {
      const key = periodLockKey(cs.customerId, cs.serviceCatalog.taskCategoryId, period);
      await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))) AS lock`;
      const eligible = await findMissingSop(tx, dashboardScope.ids, period, new Date(), { serviceIds: [id] });
      if (!eligible.some(item => item.serviceId === id)) return 0;
    }

    if (cs.status !== "ACTIVE" || !cs.active || !cs.serviceCatalog.active) {
      throw new ValidationError("Dịch vụ chưa ở trạng thái đang hoạt động.");
    }
    const coverage = await loadServiceContractCoverage(tx, cs.customerId);
    const periodStart = period + "-01";
    const periodEnd = contractDate(new Date(Date.UTC(y, m, 1)));
    const inPeriod = (start: Date | null, end: Date | null) =>
      (!start || contractDate(start) < periodEnd) && (!end || contractDate(end) >= periodStart);
    const covered = coverage.items.filter(({ contract }) => inPeriod(documentStart(contract), documentEnd(contract)));
    assertServicesCovered({ ...coverage, catalogIds: new Set(covered.map((entry) => entry.serviceCatalogId)) },
      [{ serviceCatalogId: cs.serviceCatalogId, name: cs.serviceCatalog.name }]);
    if (!inPeriod(cs.startDate, cs.endDate)) throw new ValidationError("Kỳ sinh việc nằm ngoài thời gian cung ứng dịch vụ.");
    const customerId = cs.customerId;
    const categoryId = cs.serviceCatalog.taskCategoryId;

    const c = await tx.customer.findFirst({
      where: { id: customerId, deletedAt: null },
      select: { id: true, name: true, assigneeId: true, managerId: true, executorId: true, serviceStatus: true },
    });
    if (!c) throw new NotFoundError("Không tìm thấy khách hàng");
    if (c.serviceStatus !== "ACTIVE") throw new ValidationError("Khách hàng chưa ở trạng thái đang hoạt động.");

    const category = await tx.taskCategory.findFirst({
      where: { id: categoryId, active: true },
    });
    if (!category) throw new NotFoundError("Không tìm thấy danh mục quy trình");

    const managerId = customAssignments?.managerId !== undefined ? customAssignments.managerId : (cs.managerId ?? c.managerId);
    const assigneeId = customAssignments?.assigneeId !== undefined ? customAssignments.assigneeId : (cs.assigneeId ?? c.assigneeId);
    const executorId = customAssignments?.executorId !== undefined ? customAssignments.executorId : (cs.executorId ?? c.executorId);

    // Xoá cứng các task nháp/đã xoá mềm thuộc dịch vụ này trong kỳ để tránh xung đột chỉ mục unique khi sinh lại
    await tx.taskChecklistItem.deleteMany({
      where: { task: { customerServiceId: cs.id, period, deletedAt: { not: null } } },
    });
    await tx.taskRevert.deleteMany({
      where: { task: { customerServiceId: cs.id, period, deletedAt: { not: null } } },
    });
    await tx.task.deleteMany({
      where: { customerServiceId: cs.id, period, deletedAt: { not: null } },
    });

    // Tìm hoặc tạo parentTask đại diện cho dịch vụ cụ thể trong kỳ này (unique theo customerServiceId + period + type)
    let parent = await tx.task.findFirst({
      where: { customerServiceId: cs.id, period, type: PARENT_JOB_TYPE, deletedAt: null },
      select: { id: true },
    });

    if (!parent) {
      parent = await tx.task.create({
        data: {
          customerId,
          customerServiceId: cs.id,
          period,
          categoryId,
          type: PARENT_JOB_TYPE,
          title: `${category.name}${cs.serviceCatalog.name ? ` (${cs.serviceCatalog.name})` : ""} - Kỳ ${period}`,
          status: TaskStatus.TODO,
          dueAt: dueForStage(period, 2), // Hạn mặc định giai đoạn cuối
          managerId,
          assigneeId,
          executorId: null,
        },
      });
    }

    const billingCycle = cs.billingCycle ?? "THANG";
    const effectiveDisabledStageIds = disabledStageIds.length > 0 ? disabledStageIds : (cs.serviceCatalog.disabledStageIds ?? []);
    const effectiveDisabledTemplateIds = disabledTemplateIds.length > 0 ? disabledTemplateIds : (cs.serviceCatalog.disabledTemplateIds ?? []);

    const createdCount = await ensureAllStages(
      parent.id,
      c,
      billingCycle,
      period,
      categoryId,
      { managerId, assigneeId, executorId },
      effectiveDisabledStageIds,
      effectiveDisabledTemplateIds,
      cs.id,
      tx
    );

    // Tự động tính toán trạng thái chuẩn cho Kỳ làm việc cha ngay sau khi sinh việc
    await recomputeParentStatus(parent.id, tx);

    return createdCount;
  }, { timeout: 30_000 });
}

/// Sinh công việc tự động định kỳ cho tất cả khách hàng hoạt động trong kỳ "YYYY-MM"
export async function generateMonthlyTasks(actor: Actor, period: string) {
  if (actor.role !== "CEO" && actor.role !== "MANAGER" && !actor.roles.includes("SYSTEM_CRON")) {
    throw new ForbiddenError("Không có quyền sinh công việc hàng kỳ");
  }

  const monthStart = periodMonthStartUTC(period);
  const { y, m } = parsePeriod(period);
  const periodStart = monthStart;
  const periodEnd = new Date(Date.UTC(y, m, 1));

  // Lấy các khách hàng ACTIVE hoặc vừa mới chuyển sang trạng thái ngưng hoạt động trong kỳ này
  const customers = await prisma.customer.findMany({
    where: {
      deletedAt: null,
      OR: [
        { serviceStatus: ServiceStatus.ACTIVE },
        {
          serviceStatus: { in: [ServiceStatus.PAUSED, ServiceStatus.CHURNED, ServiceStatus.DISSOLVED] },
          statusEffectiveAt: { gt: monthStart },
        },
      ],
    },
    select: { id: true, name: true, assigneeId: true, managerId: true, executorId: true, taxPeriod: true },
  });

  let created = 0;
  let failed = 0;

  for (const c of customers) {
    try {
      // Lấy danh sách dịch vụ đăng ký đang hoạt động của khách hàng này trong kỳ hiệu lực
      const activeServices = await prisma.customerService.findMany({
        where: {
          customerId: c.id,
          status: "ACTIVE",
          OR: [
            { startDate: null },
            { startDate: { lt: periodEnd } }
          ],
          AND: [
            {
              OR: [
                { endDate: null },
                { endDate: { gte: periodStart } }
              ]
            }
          ],
          serviceCatalog: {
            active: true,
            taskCategoryId: { not: null },
          },
        },
        include: {
          serviceCatalog: true,
        },
      });

      const coverage = await loadServiceContractCoverage(prisma, c.id);
      for (const cs of activeServices) {
        if (!coverage.catalogIds.has(cs.serviceCatalogId)) continue;
        const catId = cs.serviceCatalog.taskCategoryId!;

        // Dịch vụ Vụ việc không sinh tự động trong batch hàng tháng
        if (cs.billingCycle === "VU_VIEC" || cs.workFrequency === "VU_VIEC") {
          continue;
        }

        try {
          // Kiểm tra xem khách hàng có bất kỳ cấu hình đầu việc nào được kích hoạt trong danh mục này không
          const enabledTemplates = await enabledTemplatesFor(c.id, catId, cs.billingCycle, cs.serviceCatalog.disabledTemplateIds ?? []);
          if (enabledTemplates.length === 0) continue;

          const count = await generateJobForCustomer(cs, period, actor, {
            managerId: cs.managerId,
            assigneeId: cs.assigneeId,
            executorId: cs.executorId ?? c.executorId,
          }, cs.serviceCatalog.disabledStageIds ?? [], cs.serviceCatalog.disabledTemplateIds ?? []);
          created += count;
        } catch (e) {
          failed++;
          console.error(
            `[generateMonthlyTasks] Lỗi sinh việc cho KH ${c.name} (${c.id}) - Danh mục ${catId} - Kỳ ${period}:`,
            e
          );
        }
      }
    } catch (e) {
      failed++;
      console.error(`[generateMonthlyTasks] Lỗi truy vấn dịch vụ của KH ${c.name} (${c.id}):`, e);
    }
  }

  await audit({
    userId: actor.userId,
    action: "ops.generateMonthlyTasks",
    entityType: "Task",
    detail: `Kỳ ${period}: Đã sinh ${created} đầu việc (${failed} danh mục lỗi)`,
  });

  return { created, failed };
}

/// Sinh quy trình việc cho riêng 1 khách hàng cụ thể trong kỳ "YYYY-MM"
export async function generateTasksForCustomer(actor: Actor, customerId: string, period: string) {
  if (!canEditCustomer(actor.role)) {
    throw new ForbiddenError("Không có quyền yêu cầu sinh công việc");
  }

  const c = await prisma.customer.findFirst({
    where: { id: customerId, deletedAt: null },
    select: { id: true, name: true, serviceStatus: true, taxPeriod: true, executorId: true },
  });
  if (!c) throw new NotFoundError("Không tìm thấy khách hàng");

  if (c.serviceStatus !== "ACTIVE") {
    throw new ValidationError("Không thể sinh việc cho khách hàng chưa ở trạng thái Đang hoạt động.");
  }

  const { y } = parsePeriod(period);
  const periodStart = periodMonthStartUTC(period);
  const periodEnd = new Date(Date.UTC(y, parsePeriod(period).m, 1));

  // Lấy danh sách dịch vụ đăng ký đang hoạt động của khách hàng này trong kỳ hiệu lực
  const activeServices = await prisma.customerService.findMany({
    where: {
      customerId,
      status: "ACTIVE",
      OR: [
        { startDate: null },
        { startDate: { lt: periodEnd } }
      ],
      AND: [
        {
          OR: [
            { endDate: null },
            { endDate: { gte: periodStart } }
          ]
        }
      ],
      serviceCatalog: {
        active: true,
        taskCategoryId: { not: null },
      },
    },
    include: {
      serviceCatalog: true,
    },
  });

  let created = 0;
  const coverage = await loadServiceContractCoverage(prisma, customerId);
  for (const cs of activeServices) {
    if (!coverage.catalogIds.has(cs.serviceCatalogId)) continue;
    const catId = cs.serviceCatalog.taskCategoryId!;

    if (cs.billingCycle === "VU_VIEC" || cs.workFrequency === "VU_VIEC") {
      const existsAnywhere = await prisma.task.count({
        where: {
          customerServiceId: cs.id,
          type: PARENT_JOB_TYPE,
          deletedAt: null,
        },
      });
      if (existsAnywhere > 0) {
        continue;
      }
    }

    const enabledTemplates = await enabledTemplatesFor(customerId, catId, cs.billingCycle, cs.serviceCatalog.disabledTemplateIds ?? []);
    if (enabledTemplates.length === 0) continue;

    const count = await generateJobForCustomer(cs, period, actor, {
      managerId: cs.managerId,
      assigneeId: cs.assigneeId,
      executorId: cs.executorId ?? c.executorId,
    }, cs.serviceCatalog.disabledStageIds ?? [], cs.serviceCatalog.disabledTemplateIds ?? []);
    created += count;
  }

  await audit({
    userId: actor.userId,
    action: "ops.generateForCustomer",
    entityType: "Customer",
    entityId: customerId,
    detail: `Kỳ ${period}: Sinh thành công ${created} đầu việc cho khách hàng`,
  });

  return { created };
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION: Time Tracking — Bấm giờ thực tế (Bước 4.3)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Tải task và kiểm tra quyền truy cập.
 * Người được thao tác: assignee / reviewer / manager / executor của task hoặc task cha,
 * hoặc vai trò có quyền quản lý (CEO/MANAGER).
 */
interface TaskTimerFields {
  id: string;
  title: string;
  type: string | null;
  templateId: string | null;
  assigneeId: string | null;
  managerId: string | null;
  executorId: string | null;
  parentTaskId: string | null;
  // Gate & Lock & Snapshot fields
  phase: number | null;
  isGate: boolean;
  requiresReview: boolean;
  prerequisiteTemplateId: string | null;
  customerId: string | null;
  period: string | null;
  categoryId: string | null;
  // Timer fields
  status: TaskStatus;
  startedAt: Date | null;
  pausedAt: Date | null;
  pausedSeconds: number;
  waitStartedAt: Date | null;
  autoPaused: boolean;
  actualHours: number | null;
  benchmarkHours: number | null;
  hoursCapped: boolean;
  revertedAt: Date | null;
  stuckAt: Date | null;
  stuckLevel: string | null;
  parentTask: {
    managerId: string | null;
    assigneeId: string | null;
    executorId: string | null;
  } | null;
}

function canManageTask(role: string): boolean {
  return role === "CEO" || role === "MANAGER";
}

export type TaskAccessCheckable = {
  id?: string;
  assigneeId?: string | null;
  managerId?: string | null;
  executorId?: string | null;
  children?: { executorId?: string | null; assigneeId?: string | null; deletedAt?: Date | null }[];
  customer?: {
    id?: string;
    managerId?: string | null;
    assigneeId?: string | null;
    executorId?: string | null;
  } | null;
  parentTask?: {
    assigneeId?: string | null;
    managerId?: string | null;
    executorId?: string | null;
    customer?: {
      managerId?: string | null;
      assigneeId?: string | null;
      executorId?: string | null;
    } | null;
  } | null;
} | null | undefined;

/**
 * Kiểm tra phân quyền truy cập và thao tác trên công việc (Task / SOP):
 * 1. CEO: Toàn quyền thao tác, xem toàn bộ danh sách công việc.
 * 2. Quản lý (MANAGER): Toàn quyền thao tác, xem full danh sách công việc của khách mình quản lý, phụ trách, và cấp dưới phụ trách.
 * 3. Phụ trách (Chuyên viên): Toàn quyền thao tác, xem full danh sách công việc (job cha và mọi bước con) của khách mình phụ trách.
 * 4. Người thực hiện (Staff / Kế toán viên): CHỈ tương tác và xem được công việc mình được giao.
 */
export function assertTaskAccess(
  actor: Actor,
  task: TaskAccessCheckable,
  permission: "read" | "write" = "read",
  subordinateIds?: string[]
): void {
  if (!task) {
    throw new NotFoundError("Không tìm thấy công việc");
  }

  // 1. CEO: Toàn quyền xem và thao tác trên mọi công việc
  if (actor.role === "CEO") {
    return;
  }

  const userId = actor.userId;
  const subIds = subordinateIds ?? [];

  // Đồng bộ với taskScopeWhere(includeChildWorker=true): được giao bước con
  // thì được đọc công việc cha, không suy ra quyền thao tác trên cha.
  if (permission === "read") {
    const scopeIds = new Set([userId, ...subIds]);
    if (task.children?.some(child => !child.deletedAt &&
      ((child.executorId && scopeIds.has(child.executorId)) || (child.assigneeId && scopeIds.has(child.assigneeId))))) return;
  }

  // Người thực hiện có quyền truy cập đầu việc được giao.
  if (task.executorId === userId || task.parentTask?.assigneeId === userId || task.parentTask?.managerId === userId) {
    return;
  }

  const explicitManagerId = task.managerId ?? task.parentTask?.managerId;
  const explicitAssigneeId = task.assigneeId ?? task.parentTask?.assigneeId;

  // 2. Quản lý (MANAGER): Toàn quyền xem và thao tác trên các việc của khách mình quản lý, phụ trách, hoặc cấp dưới phụ trách
  if (actor.role === "MANAGER") {
    // Nếu công việc đã được chỉ định tường minh Quản lý khác (không phải mình và không nằm trong cấp dưới của mình), lập tức từ chối
    if (explicitManagerId && explicitManagerId !== userId && !subIds.includes(explicitManagerId)) {
      throw new ForbiddenError(
        permission === "write"
          ? "Bạn không có quyền thao tác trên công việc ngoài phạm vi quản lý (do Quản lý khác phụ trách)"
          : "Bạn không có quyền xem thông tin công việc ngoài phạm vi quản lý (do Quản lý khác phụ trách)"
      );
    }

    // Nếu công việc đã được chỉ định tường minh Chuyên viên khác (không phải mình và không nằm trong cấp dưới của mình),
    // và explicitManagerId cũng không phải mình/cấp dưới, lập tức từ chối
    if (explicitAssigneeId && explicitAssigneeId !== userId && !subIds.includes(explicitAssigneeId)) {
      if (!explicitManagerId || (explicitManagerId !== userId && !subIds.includes(explicitManagerId))) {
        throw new ForbiddenError(
          permission === "write"
            ? "Bạn không có quyền thao tác trên công việc ngoài phạm vi quản lý (do Quản lý khác phụ trách)"
            : "Bạn không có quyền xem thông tin công việc ngoài phạm vi quản lý (do Quản lý khác phụ trách)"
        );
      }
    }

    const taskManagerId =
      explicitManagerId ??
      task.customer?.managerId ??
      task.parentTask?.customer?.managerId;

    const taskAssigneeId =
      explicitAssigneeId ??
      task.customer?.assigneeId ??
      task.parentTask?.customer?.assigneeId;

    const isMyTeam =
      taskManagerId === userId ||
      taskAssigneeId === userId ||
      task.managerId === userId ||
      task.assigneeId === userId ||
      task.executorId === userId ||

      (taskAssigneeId && subIds.includes(taskAssigneeId)) ||
      (taskManagerId && subIds.includes(taskManagerId)) ||
      (task.assigneeId && subIds.includes(task.assigneeId)) ||
      (task.managerId && subIds.includes(task.managerId)) ||
      (task.executorId && subIds.includes(task.executorId));

    if (isMyTeam) {
      return;
    }

    // Nếu không có thông tin subordinateIds truyền vào (fallback), kiểm tra liên quan trực tiếp
    if (subIds.length === 0 && (task.managerId === userId || task.assigneeId === userId || task.executorId === userId)) {
      return;
    }

    throw new ForbiddenError(
      permission === "write"
        ? "Bạn không có quyền thao tác trên công việc ngoài phạm vi quản lý của nhóm mình"
        : "Bạn không có quyền xem thông tin công việc ngoài phạm vi quản lý của nhóm mình"
    );
  }

  const taskAssigneeId =
    explicitAssigneeId ??
    task.customer?.assigneeId ??
    task.parentTask?.customer?.assigneeId;

  // 3. Phụ trách (Chuyên viên): Toàn quyền thao tác, xem full danh sách công việc của khách mình phụ trách
  // Chuẩn ERP: Nếu task/parentTask đã có explicitAssigneeId, chỉ người đó (hoặc cấp trên) mới là Chuyên viên phụ trách.
  // Tuyệt đối KHÔNG fallback về customer.assigneeId nếu explicitAssigneeId đã được chỉ định cho người khác!
  if (explicitAssigneeId && explicitAssigneeId !== userId && !subIds.includes(explicitAssigneeId)) {
    // Không cho phép nhận quyền Chuyên viên phụ trách
  } else {
    const isSpecialistInCharge =
      taskAssigneeId === userId ||
      task.parentTask?.assigneeId === userId ||
      (!explicitAssigneeId && task.customer?.assigneeId === userId) ||
      (taskAssigneeId && subIds.includes(taskAssigneeId));

    if (isSpecialistInCharge) {
      return;
    }
  }

  // 4. Người thực hiện (Staff / Kế toán viên):
  // Chỉ xem được công việc mình được giao
  if (permission === "read") {
    const isAssignedDirectly =
      task.executorId === userId ||
      task.assigneeId === userId;

    if (isAssignedDirectly) {
      return;
    }
    throw new ForbiddenError("Bạn không có quyền xem công việc này (chỉ được xem công việc được giao cho mình)");
  }

  // Thao tác (write): Bắt buộc phải là người thực hiện trực tiếp của task này
  const isDirectExecutor =
    task.executorId === userId ||
    (task.assigneeId === userId && !task.executorId);

  if (isDirectExecutor) {
    return;
  }

  throw new ForbiddenError("Bạn không có quyền thao tác trên công việc này (chỉ được thao tác trên các đầu việc được giao cho mình)");
}

async function loadTaskForTimer(actor: Actor, taskId: string): Promise<TaskTimerFields> {
  const t = await prisma.task.findFirst({
    where: { id: taskId, deletedAt: null },
    select: {
      id: true,
      title: true,
      type: true,
      templateId: true,
      assigneeId: true,
      managerId: true,
      executorId: true,
      parentTaskId: true,
      phase: true,
      isGate: true,
      requiresReview: true,
      prerequisiteTemplateId: true,
      customerId: true,
      period: true,
      categoryId: true,
      status: true,
      startedAt: true,
      pausedAt: true,
      pausedSeconds: true,
      waitStartedAt: true,
      autoPaused: true,
      actualHours: true,
      benchmarkHours: true,
      hoursCapped: true,
      revertedAt: true,
      stuckAt: true,
      stuckLevel: true,
      customer: { select: { id: true, managerId: true, assigneeId: true, executorId: true } },
      parentTask: {
        select: {
          managerId: true,
          assigneeId: true,
          executorId: true,
          customer: { select: { managerId: true, assigneeId: true, executorId: true } },
        },
      },
    },
  });
  if (!t) throw new NotFoundError("Không tìm thấy công việc");

  // Lock status check
  if (t.customerId && t.categoryId && t.period) {
    const lockKey = `lock:${t.customerId}:${t.categoryId}:${t.period}`;
    const lockSetting = await prisma.systemSetting.findUnique({ where: { key: lockKey } });
    if (lockSetting) {
      throw new ValidationError("Kỳ vận hành đã bị khóa, không thể thay đổi trạng thái công việc");
    }
  }

  const subordinates = actor.role === "CEO" ? [] : await getSubordinateUserIds(actor.userId);
  assertTaskAccess(actor, t, "write", subordinates);

  return t;
}

// ─── Bắt đầu ─────────────────────────────────────────────────────────────────

/**
 * Bắt đầu làm việc — chuyển trạng thái sang IN_PROGRESS.
 */
export async function startTask(actor: Actor, taskId: string) {
  const t = await loadTaskForTimer(actor, taskId);
  if (t.status === TaskStatus.IN_PROGRESS) return;
  if (t.status !== TaskStatus.TODO) {
    throw new ValidationError("Chỉ bắt đầu công việc ở trạng thái Cần làm. Việc đã gửi duyệt phải được trả lại trước.");
  }

  // Chặn bắt đầu trực tiếp trên Kỳ làm việc cha
  const childrenCount = await prisma.task.count({
    where: { parentTaskId: taskId, deletedAt: null },
  });
  if (childrenCount > 0) {
    throw new ValidationError("Không thể bắt đầu trực tiếp trên Kỳ làm việc. Vui lòng bấm 'Bắt đầu' trên từng đầu việc con bên trong.");
  }

  if (t.executorId && t.executorId !== actor.userId) {
    throw new ForbiddenError("Công việc đã được phân công cho người khác. Không được thao tác hộ (vui lòng nhận việc hoặc đổi người thực hiện nếu muốn làm)");
  }

  if (await gateBlocked(t)) {
    throw new ValidationError("Giai đoạn trước đó chưa hoàn thành cửa khóa (Gate), không thể bắt đầu công việc");
  }

  await prisma.$transaction(async (tx) => {
    const started = await tx.task.updateMany({
      where: { id: taskId, deletedAt: null, status: TaskStatus.TODO, executorId: t.executorId },
      data: {
        status: TaskStatus.IN_PROGRESS,
        startedAt: t.revertedAt ? new Date() : t.startedAt ?? new Date(),
        ...(t.revertedAt ? { pausedSeconds: 0, autoPaused: false } : {}),
        executorId: t.executorId ?? actor.userId,
        pausedAt: null,
        stuckAt: null,
        stuckLevel: null,
        stuckNote: null,
        waitStartedAt: null,
        waitNote: null,
      },
    });
    if (!started.count) throw new ConflictError("Công việc đã thay đổi. Vui lòng tải lại.");
    await audit({ userId: actor.userId, action: "ops.startTask", entityType: "Task", entityId: taskId, detail: { meta: { title: t.title, customerId: t.customerId, period: t.period, previousStatus: t.status } } }, tx);
  });
  await recomputeParentStatus(t.parentTaskId);
}

// ─── Tạm dừng & Tiếp tục ──────────────────────────────────────────────────────

/**
 * Tạm dừng công việc (idempotent / kiểm tra trạng thái).
 */
export async function pauseTask(actor: Actor, taskId: string) {
  const t = await loadTaskForTimer(actor, taskId);
  if (t.status !== TaskStatus.IN_PROGRESS) {
    throw new ValidationError("Chỉ tạm dừng việc đang làm");
  }
  if (t.executorId && t.executorId !== actor.userId) {
    throw new ForbiddenError("Công việc đã được phân công cho người khác. Không được thao tác hộ");
  }
  if (t.pausedAt) return;
  await prisma.$transaction(async (tx) => {
    const paused = await tx.task.updateMany({
      where: { id: taskId, deletedAt: null, status: TaskStatus.IN_PROGRESS, pausedAt: null, executorId: t.executorId },
      data: {
        pausedAt: new Date(),
      },
    });
    if (!paused.count) throw new ConflictError("Công việc đã thay đổi. Vui lòng tải lại.");
    await audit({ userId: actor.userId, action: "ops.pauseTask", entityType: "Task", entityId: taskId, detail: { meta: { title: t.title, customerId: t.customerId, period: t.period, previousStatus: t.status } } }, tx);
  });
}

/**
 * Tiếp tục làm việc.
 */
export async function resumeTask(actor: Actor, taskId: string) {
  const t = await loadTaskForTimer(actor, taskId);
  if (t.status !== TaskStatus.IN_PROGRESS) throw new ValidationError("Chỉ tiếp tục công việc đang làm và đã tạm dừng.");
  if (t.executorId && t.executorId !== actor.userId) {
    throw new ForbiddenError("Công việc đã được phân công cho người khác. Không được thao tác hộ");
  }
  const now = new Date();
  let addedSeconds = 0;
  if (t.pausedAt) {
    addedSeconds = Math.max(0, Math.floor((now.getTime() - new Date(t.pausedAt).getTime()) / 1000));
  }
  if (!t.pausedAt) return;
  await prisma.$transaction(async (tx) => {
    const resumed = await tx.task.updateMany({
      where: { id: taskId, deletedAt: null, status: TaskStatus.IN_PROGRESS, pausedAt: t.pausedAt, executorId: t.executorId },
      data: {
        pausedAt: null,
        pausedSeconds: (t.pausedSeconds ?? 0) + addedSeconds,
        status: TaskStatus.IN_PROGRESS,
      },
    });
    if (!resumed.count) throw new ConflictError("Công việc đã thay đổi. Vui lòng tải lại.");
    await audit({ userId: actor.userId, action: "ops.resumeTask", entityType: "Task", entityId: taskId, detail: { meta: { title: t.title, customerId: t.customerId, period: t.period, previousStatus: t.status } } }, tx);
  });
  await recomputeParentStatus(t.parentTaskId);
}

// ─── Chờ tài liệu ─────────────────────────────────────────────────────────────

/**
 * Chuyển sang "Chờ tài liệu KH" (WAITING_DOCS) — lưu ghi chú lý do chờ.
 */
export async function waitForDocs(actor: Actor, taskId: string, waitNote?: string) {
  const t = await loadTaskForTimer(actor, taskId);
  if (t.type === ADHOC_STEP && await gateBlocked(t)) throw new ValidationError("Cần hoàn thành bước khóa trước.");
  if (t.status !== TaskStatus.IN_PROGRESS && t.status !== TaskStatus.TODO) {
    throw new ValidationError("Chỉ chuyển trạng thái Chờ tài liệu khi việc đang làm hoặc chưa bắt đầu");
  }
  if (t.executorId && t.executorId !== actor.userId) throw new ForbiddenError("Chỉ người thực hiện được thay đổi trạng thái chờ tài liệu.");
  const now = new Date();
  const pausedSeconds = t.pausedAt ? Math.max(0, Math.floor((now.getTime() - new Date(t.pausedAt).getTime()) / 1000)) : 0;

  const waiting = await prisma.task.updateMany({
    where: { id: taskId, deletedAt: null, status: t.status, pausedAt: t.pausedAt, executorId: t.executorId },
    data: {
      status: TaskStatus.WAITING_DOCS,
      waitStartedAt: now,
      waitNote: waitNote ?? null,
      pausedAt: null,
      pausedSeconds: { increment: pausedSeconds },
    },
  });
  if (!waiting.count) throw new ConflictError("Công việc đã thay đổi. Vui lòng tải lại.");
  await recomputeParentStatus(t.parentTaskId);
  await audit({
    userId: actor.userId,
    action: "ops.waitForDocs",
    entityType: "Task",
    entityId: taskId,
    detail: waitNote?.slice(0, 100),
  });
}

/**
 * KH đã cung cấp đủ tài liệu — kết thúc chờ, chuyển về IN_PROGRESS.
 */
export async function docsReceived(actor: Actor, taskId: string) {
  const t = await loadTaskForTimer(actor, taskId);
  if (t.type === ADHOC_STEP && await gateBlocked(t)) throw new ValidationError("Cần hoàn thành bước khóa trước.");
  if (t.status !== TaskStatus.WAITING_DOCS) {
    throw new ValidationError("Không ở trạng thái Chờ tài liệu");
  }
  if (t.executorId && t.executorId !== actor.userId) throw new ForbiddenError("Chỉ người thực hiện được xác nhận đã nhận tài liệu.");
  const now = new Date();
  const waitedSeconds = t.startedAt && t.waitStartedAt ? Math.max(0, Math.floor((now.getTime() - new Date(t.waitStartedAt).getTime()) / 1000)) : 0;
  const needsNewSession = !t.startedAt || (t.revertedAt != null && t.startedAt < t.revertedAt);

  await prisma.$transaction(async (tx) => {
    const received = await tx.task.updateMany({
      where: { id: taskId, deletedAt: null, status: TaskStatus.WAITING_DOCS, waitStartedAt: t.waitStartedAt, executorId: t.executorId },
      data: {
        status: TaskStatus.IN_PROGRESS,
        waitStartedAt: null,
        waitNote: null,
        startedAt: needsNewSession ? now : t.startedAt,
        executorId: t.executorId ?? actor.userId,
        pausedSeconds: needsNewSession ? 0 : { increment: waitedSeconds },
      },
    });
    if (!received.count) throw new ConflictError("Công việc đã thay đổi. Vui lòng tải lại.");
    await audit({ userId: actor.userId, action: "ops.docsReceived", entityType: "Task", entityId: taskId, detail: { meta: { title: t.title, customerId: t.customerId, period: t.period, previousStatus: t.status } } }, tx);
  });
  await recomputeParentStatus(t.parentTaskId);
}

// ─── Hoàn thành ───────────────────────────────────────────────────────────────

/**
 * Hoàn thành công việc — kiểm tra checklist bắt buộc, prerequisite và gate, chuyển trạng thái sang REVIEW hoặc DONE.
 */
export async function completeTask(
  actor: Actor,
  taskId: string,
  note?: string,
  customActualHours?: number | null
) {
  const t = await loadTaskForTimer(actor, taskId);
  if (completesByQcSubmission(t.type, t.requiresReview)) throw new ValidationError("Vui lòng nộp hồ sơ QC cho bước này.");
  if (t.status === TaskStatus.REVIEW || t.status === TaskStatus.DONE || t.status === TaskStatus.SUBMITTED || t.status === TaskStatus.DELIVERED) {
    throw new ValidationError("Công việc đã gửi duyệt hoặc hoàn thành. Cần được trả lại trước khi chỉnh sửa.");
  }

  // Chặn hoàn thành trực tiếp trên Kỳ làm việc cha
  const childrenCount = await prisma.task.count({
    where: { parentTaskId: taskId, deletedAt: null },
  });
  if (childrenCount > 0) {
    throw new ValidationError("Không thể trực tiếp đánh dấu hoàn thành Kỳ làm việc. Kỳ làm việc sẽ tự động hoàn thành khi tất cả các đầu việc con bên trong được hoàn tất.");
  }

  if (t.status === TaskStatus.STUCK) {
    throw new ValidationError("Công việc đang bị vướng mắc (STUCK), không thể hoàn thành. Vui lòng gỡ vướng trước.");
  }
  if (t.status === TaskStatus.WAITING_DOCS) {
    throw new ValidationError("Công việc đang chờ tài liệu (WAITING_DOCS), không thể hoàn thành. Vui lòng nhận đủ tài liệu trước.");
  }

  if (t.executorId && t.executorId !== actor.userId) {
    throw new ForbiddenError("Công việc đã được phân công cho người khác. Không được thao tác hộ");
  }

  if (await gateBlocked(t)) {
    throw new ValidationError("Giai đoạn trước đó chưa hoàn thành cửa khóa (Gate), không thể hoàn tất công việc");
  }

  // Kiểm tra checklist bắt buộc trước khi hoàn thành
  const incompleteRequired = await prisma.taskChecklistItem.findFirst({
    where: {
      taskId: t.id,
      isRequired: true,
      done: false,
    },
    select: { title: true },
  });
  if (incompleteRequired) {
    throw new ValidationError(`Checklist bắt buộc '${incompleteRequired.title}' chưa hoàn thành`);
  }

  // 2. Kiểm tra prerequisite đã hoàn thành trong cùng kỳ
  const prereqTemplateId = t.prerequisiteTemplateId ?? (
    t.templateId
      ? (await prisma.taskTemplate.findUnique({
          where: { id: t.templateId },
          select: { prerequisiteId: true },
        }))?.prerequisiteId
      : null
  );
  if (prereqTemplateId) {
    const prereqTask = await prisma.task.findFirst({
      where: {
        parentTaskId: t.parentTaskId,
        templateId: prereqTemplateId,
        deletedAt: null,
      },
      select: { status: true, title: true, requiresReview: true },
    });
    if (prereqTask && !isStepComplete(prereqTask)) {
      throw new ValidationError(`Công việc trước đó '${prereqTask.title}' chưa hoàn thành`);
    }
  }

  const now = new Date();

  // Tính giờ thực tế và áp trần tự động (Task 1.3 - Labor Hours & hoursCapped)
  let finalActualHours: number | null = null;
  let isCapped = false;

  if (customActualHours !== undefined && customActualHours !== null && !isNaN(customActualHours)) {
    const { hours, capped } = applyCap(customActualHours, t.benchmarkHours);
    finalActualHours = hours;
    isCapped = capped;
  } else if (t.startedAt) {
    const session = sessionHours({
      startedAt: t.startedAt,
      now,
      pausedSeconds: t.pausedSeconds ?? 0,
      waitStartedAt: t.waitStartedAt,
      pausedAt: t.pausedAt,
    });
    const isRedo = t.revertedAt != null;
    const totalSession = isRedo ? (t.actualHours ?? 0) + session : session;
    const { hours, capped } = applyCap(totalSession, t.benchmarkHours);
    finalActualHours = hours;
    isCapped = capped;
  } else {
    finalActualHours = t.benchmarkHours ?? 1.0;
  }

  // Hoàn thành tạo trạng thái DONE. Task QC/Gate sẽ nộp hồ sơ ở bước kế tiếp để vào REVIEW.
  const targetStatus = TaskStatus.DONE;

  const isRedo = t.revertedAt != null;

  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "tasks" WHERE id = ${taskId} FOR UPDATE`;
    const incomplete = await tx.taskChecklistItem.findFirst({ where: { taskId, isRequired: true, done: false }, select: { title: true } });
    if (incomplete) throw new ValidationError(`Checklist bắt buộc '${incomplete.title}' chưa hoàn thành`);
    const completed = await tx.task.updateMany({
      where: { id: taskId, status: t.status, executorId: t.executorId, pausedAt: t.pausedAt },
      data: {
        completedAt: now,
        status: targetStatus,
        executorId: t.executorId ?? actor.userId,
        actualHours: finalActualHours,
        hoursCapped: isCapped,
        pausedAt: null,
        waitStartedAt: null,
        waitNote: null,
        revertedAt: null,
        revertReason: null,
        revertedById: null,
        resolutionNote: note ?? null,
      },
    });
    if (!completed.count) throw new ConflictError("Công việc đã thay đổi. Vui lòng tải lại.");
  });

  // Tái tính trạng thái của task cha
  await recomputeParentStatus(t.parentTaskId);

  await audit({
    userId: actor.userId,
    action: isRedo ? "ops.completeTask.redo" : "ops.completeTask",
    entityType: "Task",
    entityId: taskId,
    detail: `-> ${targetStatus}${finalActualHours != null ? ` (${finalActualHours}h${isCapped ? " - hoursCapped" : ""})` : ""}${note ? ` | note: ${note}` : ""}`,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION: Stuck Escalation — Báo cáo vướng mắc & Leo thang cảnh báo (Bước 4.3)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Danh sách người nhận dự phòng khi vướng mắc "mồ côi" (KH chưa gán reviewer/manager):
 * báo cho mọi CEO + MANAGER đang hoạt động.
 */
async function stuckFallbackRecipients(): Promise<string[]> {
  const us = await prisma.user.findMany({
    where: { deletedAt: null, active: true, role: { in: ["CEO", "MANAGER"] } },
    select: { id: true },
  });
  return us.map((u) => u.id);
}

/**
 * Báo vướng mắc — chuyển status STUCK + lưu ghi chú; gửi thông báo đến reviewer hoặc manager.
 * Gửi người phụ trách trước, rồi chuyển lên quản lý khi cần.
 * Mồ côi (KH chưa gán ai): báo tất cả CEO/MANAGER.
 */
export async function markStuck(actor: Actor, taskId: string, note: string) {
  const trimmedNote = (note ?? "").trim();
  if (!trimmedNote) throw new ValidationError("Vui lòng mô tả vướng mắc cụ thể");

  const t = await loadTaskForTimer(actor, taskId);
  if (t.type === ADHOC_STEP && await gateBlocked(t)) throw new ValidationError("Cần hoàn thành bước khóa trước.");
  if (t.pausedAt) throw new ValidationError("Đang tạm dừng — bấm Tiếp tục trước khi báo vướng mắc");
  if (t.status === TaskStatus.REVIEW || t.status === TaskStatus.DONE || t.status === TaskStatus.SUBMITTED || t.status === TaskStatus.DELIVERED) {
    throw new ValidationError("Công việc đã gửi duyệt hoặc hoàn thành. Cần được trả lại trước khi báo vướng mắc.");
  }

  const responsibleId = t.parentTask?.assigneeId ?? t.assigneeId;
  const toResponsible = !!responsibleId && responsibleId !== actor.userId;
  const level = toResponsible ? "REVIEWER" : "MANAGER";

  const stuck = await prisma.task.updateMany({
    where: { id: taskId, status: t.status, executorId: t.executorId, pausedAt: null },
    data: {
      status: TaskStatus.STUCK,
      stuckNote: trimmedNote,
      stuckAt: new Date(),
      stuckLevel: level,
      stuckRemindedAt: new Date(),
    },
  });
  if (!stuck.count) throw new ConflictError("Công việc đã thay đổi. Vui lòng tải lại.");

  await recomputeParentStatus(t.parentTaskId);

  const target = level === "REVIEWER" ? responsibleId : (t.parentTask?.managerId ?? t.managerId);
  const parentTitle = t.parentTaskId ? (await prisma.task.findUnique({ where: { id: t.parentTaskId }, select: { title: true } }))?.title : null;
  const stepTitle = (await prisma.task.findUnique({ where: { id: taskId }, select: { title: true } }))?.title ?? "";
  const stuckContext = parentTitle ? `Công việc ${parentTitle} — Bước ${stepTitle}: ${trimmedNote}` : `${stepTitle}: ${trimmedNote}`;

  if (target && target !== actor.userId) {
    await notify(target, {
      title: level === "REVIEWER" ? "Vướng mắc cần chuyên viên xử lý" : "Vướng mắc cần quản lý xử lý",
      body: stuckContext.slice(0, 500),
      link: `/work/stuck`,
      type: "TASK_STUCK_REPORTED",
    });
  } else if (!target) {
    // Mồ côi: KH chưa gán người phụ trách → báo CEO/MANAGER
    const recips = (await stuckFallbackRecipients()).filter((u) => u !== actor.userId);
    for (const uid of recips) {
      await notify(uid, {
        title: "Vướng mắc chưa có người phụ trách",
        body: stuckContext.slice(0, 500),
        link: `/work/stuck`,
        type: "TASK_STUCK_REPORTED",
      });
    }
  }

  await audit({
    userId: actor.userId,
    action: "ops.markStuck",
    entityType: "Task",
    entityId: taskId,
    detail: `[${level}] ${trimmedNote.slice(0, 70)}`,
  });
}

/**
 * Leo thang vướng mắc lên cấp MANAGER (khi Reviewer không xử lý được / sau 4 giờ).
 */
export async function escalateStuck(actor: Actor, taskId: string) {
  const t = await loadTaskForTimer(actor, taskId);
  if (
    approvalRoles(t).assigneeId !== actor.userId &&
    approvalRoles(t).managerId !== actor.userId &&
    !canManageTask(actor.role)
  ) {
    throw new ForbiddenError("Không có quyền chuyển vướng mắc lên cấp trên");
  }
  if (t.status !== TaskStatus.STUCK) {
    throw new ValidationError("Đầu mục không còn ở trạng thái vướng mắc");
  }
  if (!t.managerId) {
    throw new ValidationError("Khách hàng chưa gán người quản lý để chuyển lên");
  }

  await prisma.task.update({
    where: { id: taskId },
    data: { stuckLevel: "MANAGER", stuckRemindedAt: new Date() },
  });

  if (t.managerId !== actor.userId) {
    const full = await prisma.task.findUnique({
      where: { id: taskId },
      select: { stuckNote: true, title: true },
    });
    await notify(t.managerId, {
      title: "Vướng mắc được chuyển lên quản lý",
      body: (full?.stuckNote ?? full?.title ?? "").slice(0, 120),
      link: `/work/stuck`,
      type: "TASK_ESCALATED",
    });
  }

  await audit({
    userId: actor.userId,
    action: "ops.escalateStuck",
    entityType: "Task",
    entityId: taskId,
  });
}

/**
 * Quản lý / Reviewer ghi hướng xử lý → gỡ vướng mắc, chuyển về IN_PROGRESS.
 * Báo người thực hiện biết để tiếp tục.
 */
export async function resolveStuck(actor: Actor, taskId: string, resolutionNote: string) {
  const trimmed = (resolutionNote ?? "").trim();
  if (!trimmed) throw new ValidationError("Vui lòng nhập hướng xử lý cụ thể");

  const t = await loadTaskForTimer(actor, taskId);
  const roles = approvalRoles(t);
  const isAssigneeSupervisor = roles.assigneeId === actor.userId && roles.executorId !== actor.userId;
  if (
    roles.managerId !== actor.userId &&
    !canManageTask(actor.role) &&
    !isAssigneeSupervisor
  ) {
    throw new ForbiddenError("Chỉ Quản lý hoặc Người phụ trách kỳ được xử lý vướng mắc");
  }
  if (t.status !== TaskStatus.STUCK) {
    throw new ValidationError("Công việc không đang ở trạng thái vướng mắc");
  }

  await prisma.task.update({
    where: { id: taskId },
    data: {
      resolutionNote: trimmed,
      status: TaskStatus.IN_PROGRESS,
      stuckAt: null,
      stuckLevel: null,
      stuckRemindedAt: null,
    },
  });

  await recomputeParentStatus(t.parentTaskId);

  // Báo người thực hiện biết để tiếp tục
  const target = t.executorId ?? t.assigneeId;
  if (target && target !== actor.userId) {
    await notify(target, {
      title: "Vướng mắc đã được giải quyết",
      body: trimmed.slice(0, 120),
      link: `/work`,
      type: "TASK_RESOLVED",
    });
  }

  await audit({
    userId: actor.userId,
    action: "ops.resolveStuck",
    entityType: "Task",
    entityId: taskId,
    detail: trimmed.slice(0, 70),
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION: Auto-Escalation Job — Tự động leo thang sau 4 giờ chưa xử lý
// ─────────────────────────────────────────────────────────────────────────────

const ESCALATION_THRESHOLD_MS = 4 * 60 * 60 * 1000; // 4 giờ

/**
 * Job định kỳ: duyệt tất cả task đang STUCK ở cấp REVIEWER, nếu đã quá 4 giờ
 * mà chưa được xử lý thì tự động leo thang lên MANAGER và gửi cảnh báo.
 * Gọi từ cron job hoặc API endpoint nội bộ có xác thực.
 */
export async function runEscalationJob(): Promise<{ escalated: number }> {
  const cutoff = new Date(Date.now() - ESCALATION_THRESHOLD_MS);

  // Tìm các task STUCK ở cấp REVIEWER đã quá 4 giờ
  const stuckTasks = await prisma.task.findMany({
    where: {
      deletedAt: null,
      status: TaskStatus.STUCK,
      stuckLevel: "REVIEWER",
      stuckRemindedAt: { lt: cutoff }, // nhắc nhở cuối cùng đã > 4h trước
      managerId: { not: null },
    },
    select: {
      id: true,
      managerId: true,
      stuckNote: true,
      title: true,
    },
  });

  let escalated = 0;
  for (const t of stuckTasks) {
    try {
      await prisma.task.update({
        where: { id: t.id },
        data: { stuckLevel: "MANAGER", stuckRemindedAt: new Date() },
      });

      if (t.managerId) {
        await notify(t.managerId, {
          title: "⚠ Vướng mắc leo thang tự động — chưa có phản hồi sau 4 giờ",
          body: (t.stuckNote ?? t.title ?? "").slice(0, 120),
          link: `/work/stuck`,
          type: "TASK_ESCALATED",
        });
      }

      escalated++;
    } catch (e) {
      console.error(`[runEscalationJob] Lỗi leo thang task ${t.id}:`, e);
    }
  }

  return { escalated };
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION: Gate Lock — Khóa dữ liệu kỳ vận hành (Bước 4.4)
// ─────────────────────────────────────────────────────────────────────────────

type GateCheckableTask = {
  phase?: number | null;
  categoryId?: string | null;
  parentTaskId?: string | null;
};

/**
 * Kiểm tra bước này có bị cửa khóa chặn không.
 * Điều kiện chặn: Gate BẬT cho danh mục này VÀ cửa khóa (isGate) của giai đoạn trước
 * trong cùng job cha chưa được hoàn thành.
 */
async function gateBlocked(t: GateCheckableTask): Promise<boolean> {
  const phase = t.phase ?? 0;
  if (phase <= 0) return false; // task cha / không có phase → không bao giờ bị chặn

  let categoryId = t.categoryId;
  if (t.parentTaskId) {
    const parent = await prisma.task.findUnique({
      where: { id: t.parentTaskId }, select: { type: true, categoryId: true },
    });
    if (parent?.type === ADHOC_JOB) {
      const gates = await prisma.task.findMany({
        where: { parentTaskId: t.parentTaskId, deletedAt: null, phase: { lt: phase }, isGate: true },
        select: { phase: true, isGate: true, status: true, requiresReview: true },
      });
      return isAdHocStepLocked(phase, gates);
    }
    categoryId ??= parent?.categoryId ?? null;
  }

  const cfg = await getGateConfig();
  if (!isGateEnabledForCategory(cfg, categoryId)) return false; // Gate TẮT → không chặn

  const gateTemplateIds = await getGateTemplateIds();

  // Lấy tất cả bước con trong cùng job cha
  const siblings = t.parentTaskId
    ? await prisma.task.findMany({
        where: { parentTaskId: t.parentTaskId, deletedAt: null },
        select: { id: true, phase: true, templateId: true, isGate: true, status: true, requiresReview: true },
      })
    : [];

  const [gateDone, stageEnforceGateMap] = await Promise.all([
    Promise.resolve(computeGateDone(siblings, gateTemplateIds)),
    getStageEnforceGateMap(categoryId),
  ]);
  return phaseGateLocked(phase, gateDone, stageEnforceGateMap);
}

/**
 * Tái tính và cập nhật trạng thái task cha dựa trên các bước con hiện tại.
 * Gọi sau mọi thay đổi trạng thái bước con.
 */
export async function recomputeParentStatus(parentTaskId: string | null, db?: Prisma.TransactionClient): Promise<void> {
  if (!parentTaskId) return;
  const sync = async (tx: Prisma.TransactionClient) => {
    await tx.$queryRaw`SELECT id FROM "tasks" WHERE id = ${parentTaskId} FOR UPDATE`;
    const parent = await tx.task.findUnique({ where: { id: parentTaskId }, select: { completedAt: true, status: true } });
    if (!parent) return;
    const children = await tx.task.findMany({ where: { parentTaskId, deletedAt: null }, select: { phase: true, status: true, requiresReview: true, revertedAt: true } });
    const derived = deriveParentStatus(children.map((step) => ({ ...step, revertPending: !!step.revertedAt })));
    if (!derived) return;
    if (derived !== "DONE") await tx.taskHandover.updateMany({ where: { taskId: parentTaskId, invalidatedAt: null }, data: { invalidatedAt: new Date() } });
    const handover = derived === "DONE" ? await tx.taskHandover.findFirst({ where: { taskId: parentTaskId, invalidatedAt: null }, select: { id: true } }) : null;
    await tx.task.update({ where: { id: parentTaskId }, data: { status: handover ? "DELIVERED" : derived, completedAt: derived === "DONE" ? parent.completedAt ?? new Date() : null } });
    const status = handover ? "DELIVERED" : derived;
    if (status !== parent.status) await audit({
      action: "ops.parentStatus", entityType: "Task", entityId: parentTaskId, detail: `${parent.status} → ${status}`,
    }, tx);
  };
  if (db) await sync(db);
  else await prisma.$transaction(sync);
}

type ApprovalRoutingTask = {
  executorId: string | null;
  assigneeId: string | null;
  managerId: string | null;
  parentTask?: { assigneeId: string | null; managerId: string | null } | null;
};

/** Người duyệt chính theo DoA: người phụ trách duyệt việc cấp dưới; manager duyệt khi assignee tự làm. */
function approvalRoles(task: ApprovalRoutingTask) {
  const assigneeId = task.parentTask?.assigneeId ?? task.assigneeId;
  const managerId = task.parentTask?.managerId ?? task.managerId;
  const executorId = task.executorId ?? assigneeId;
  return { assigneeId, managerId, executorId };
}

export function getDesignatedApproverId(task: ApprovalRoutingTask): string | null {
  const { assigneeId, managerId, executorId } = approvalRoles(task);
  const candidate = executorId === assigneeId ? managerId : assigneeId ?? managerId;
  return candidate && candidate !== executorId ? candidate : null;
}

/** Quyền duyệt mở hồ sơ trực tiếp; quản lý được can thiệp nhưng không tự duyệt. */
export function canApproveQc(actor: Pick<Actor, "userId" | "role">, task: ApprovalRoutingTask): boolean {
  const { executorId, managerId } = approvalRoles(task);
  if (executorId === actor.userId) return false;
  return actor.role === "CEO" || managerId === actor.userId || getDesignatedApproverId(task) === actor.userId;
}

/**
 * Phê duyệt bước CỬA KHÓA (isGate=true) — chỉ Reviewer/QC/CEO/MANAGER mới được phê duyệt.
 * Sau khi phê duyệt:
 * 1. Chuyển bước sang SUBMITTED (đã được phê duyệt bởi QC).
 * 2. Tái tính trạng thái task cha.
 * 3. Kiểm tra nếu toàn bộ kỳ vận hành đã được phê duyệt → khóa kỳ.
 */
export async function approveGateTask(actor: Actor, taskId: string, note?: string, submissionId?: string) {
  const task = await prisma.task.findFirst({
    where: { id: taskId, deletedAt: null },
    select: {
      id: true,
      title: true,
      status: true,
      templateId: true,
      isGate: true,
      requiresReview: true,
      parentTaskId: true,
      customerId: true,
      period: true,
      categoryId: true,
      phase: true,
      assigneeId: true,
      managerId: true,
      executorId: true,
      parentTask: { select: { assigneeId: true, managerId: true } },
    },
  });

  if (!task) throw new NotFoundError("Không tìm thấy công việc");

  const periodScope = task.customerId && task.categoryId && task.period
    ? { customerId: task.customerId, categoryId: task.categoryId, period: task.period }
    : null;
  const periodKey = periodScope ? ["lock", periodScope.customerId, periodScope.categoryId, periodScope.period].join(":") : null;

  // Kiểm tra cửa khóa giai đoạn trước đó đã mở chưa
  if (await gateBlocked(task)) {
    throw new ValidationError("Giai đoạn trước đó chưa hoàn thành cửa khóa (Gate), không thể phê duyệt bước này");
  }

  // Maker–Checker/DoA: người làm tuyệt đối không tự duyệt (CEO là override có audit).
  const executorId = task.executorId ?? task.assigneeId;
  if (executorId === actor.userId) {
    throw new ForbiddenError("Người thực hiện không được tự phê duyệt công việc của chính mình (Vi phạm nguyên tắc Maker-Checker)");
  }
  if (!canApproveQc(actor, task)) {
    throw new ForbiddenError("Bạn không phải cấp duyệt được chỉ định cho công việc này");
  }

  if (task.status !== "REVIEW") {
    if (submissionId) throw new ConflictError("Lượt nộp đã thay đổi. Vui lòng mở lại hồ sơ.");
    throw new ValidationError("Chỉ phê duyệt được công việc đang ở trạng thái Chờ duyệt QC");
  }

  // Kiểm tra đây có phải bước cửa khóa hoặc yêu cầu duyệt không
  if (!task.requiresReview) {
    throw new ValidationError("Chỉ phê duyệt được đầu việc được cấu hình Cần duyệt QC");
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    if (periodKey) {
      // Serialize approvals in this period so the last gate's approver owns the lock event.
      await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtextextended(${periodKey}, 0))) AS lock`;
      if (await tx.systemSetting.findUnique({ where: { key: periodKey } })) {
        throw new ValidationError("Kỳ vận hành đã bị khóa, không thể phê duyệt công việc");
      }
    }
    await tx.$queryRaw`SELECT id FROM "tasks" WHERE id = ${taskId} FOR UPDATE`;
    const current = await tx.task.findUnique({ where: { id: taskId }, select: { status: true } });
    if (current?.status !== "REVIEW") throw new ConflictError("Hồ sơ đã được xử lý. Vui lòng tải lại.");
    if (submissionId) {
      const latest = await tx.taskReviewSubmission.findFirst({ where: { taskId }, orderBy: { submittedAt: "desc" }, select: { id: true, approvedAt: true } });
      if (latest?.id !== submissionId || latest.approvedAt) throw new ConflictError("Lượt nộp đã thay đổi. Vui lòng mở lại hồ sơ.");
    }
    await tx.task.update({
      where: { id: taskId, status: task.status },
      data: {
        status: "SUBMITTED",
        completedAt: task.status !== "SUBMITTED" ? now : undefined,
        resolutionNote: note ?? null,
      },
    });
    await tx.taskDeliverable.updateMany({ where: { taskId, deletedAt: null }, data: { isLocked: true } });
    await tx.taskReviewSubmission.updateMany({ where: { taskId, approvedAt: null, ...(submissionId ? { id: submissionId } : {}) }, data: { approvedAt: now, approvedById: actor.userId } });
    await audit({
      userId: actor.userId, action: "ops.approveGateTask", entityType: "Task", entityId: taskId,
      detail: note?.slice(0, 80),
    }, tx);
    if (periodScope && periodKey) await maybeLockPeriod(tx, periodScope, periodKey, actor.userId);
  });
  await recomputeParentStatus(task.parentTaskId);
  for (const uid of new Set([task.executorId, task.assigneeId])) {
    if (!uid || uid === actor.userId) continue;
    await notify(uid, { title: "Hồ sơ QC đã được duyệt", body: task.title, link: `/tasks/${taskId}`, type: "TASK_APPROVED", dedupeKey: `task:${taskId}:approved:${now.toISOString()}:${uid}` });
  }
}

/** Hồ sơ của lượt nộp mới nhất, không trộn với bản nháp hoặc lượt đã trả lại. */
export async function getQcReviewSnapshot(actor: Actor, taskId: string, includeInvalid = false) {
  const task = await prisma.task.findFirst({ where: { id: taskId, deletedAt: null }, include: {
    parentTask: { select: { assigneeId: true, managerId: true } },
    customer: { select: { name: true, fileCode: true } },
    reviewSubmissions: { orderBy: { submittedAt: "desc" }, take: 1, include: { submittedBy: { select: { name: true } } } },
  } });
  if (!task) throw new NotFoundError("Không tìm thấy công việc");
  if (!canApproveQc(actor, task)) throw new ForbiddenError("Bạn không có quyền kiểm duyệt hồ sơ này");
  if (task.status !== "REVIEW" || !task.requiresReview) throw new ValidationError("Công việc không còn chờ duyệt QC");
  const submission = task.reviewSubmissions[0];
  if (!submission || submission.approvedAt) throw new ValidationError("Không tìm thấy lượt nộp QC đang chờ duyệt");
  const ids = getQcSnapshotIds(submission.deliverableIds);
  const items = await prisma.taskDeliverable.findMany({ where: { id: { in: ids }, taskId, deletedAt: null }, include: { attachment: { select: { id: true, originalName: true, size: true, deletedAt: true, storageKey: true } } } });
  const missing = !ids.length || items.length !== ids.length;
  const files = items.map(item => {
    const attachment = item.attachment && !item.attachment.deletedAt && item.attachment.storageKey ? item.attachment : null;
    const valid = item.type === "FILE" ? Boolean(attachment) : Boolean(item.url && /^https?:\/\//i.test(item.url));
    return { id: item.id, type: item.type, title: item.title, url: item.url, valid,
      attachment: attachment ? { id: attachment.id, originalName: attachment.originalName, size: attachment.size } : null };
  });
  const invalid = files.some(item => !item.valid);
  if (missing && !includeInvalid) throw new ValidationError("Hồ sơ thiếu tài liệu đã nộp. Vui lòng yêu cầu kiểm tra lại hồ sơ.");
  if (invalid && !includeInvalid) {
    throw new ValidationError("Có tài liệu đã nộp không mở được. Vui lòng kiểm tra lại hồ sơ trước khi duyệt.");
  }
  return { taskId, title: task.title, period: task.period, customer: task.customer, submissionId: submission.id,
    submittedAt: submission.submittedAt.toISOString(), submittedBy: submission.submittedBy.name, note: submission.submissionNote, valid: !missing && !invalid,
    items: files,
  };
}

function getQcSnapshotIds(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string"))] : [];
}

/**
 * Kiểm tra và khóa kỳ vận hành nếu tất cả bước Cửa khóa trong danh mục đã SUBMITTED.
 *
 * Sau khi khóa: mọi task trong kỳ đó của danh mục đó sẽ có `lockedAt` được ghi lại,
 * ngăn chặn mọi thay đổi hồi tố (retroactive edit).
 *
 * Lưu trữ thông tin khóa trong SystemSetting với key `lock:{customerId}:{categoryId}:{period}`.
 */
async function maybeLockPeriod(
  tx: Prisma.TransactionClient,
  { customerId, categoryId, period }: { customerId: string; categoryId: string; period: string },
  lockKey: string,
  userId: string,
): Promise<void> {
  // Lấy tất cả template cửa khóa (isGate) trong danh mục
  const gateTemplates = await tx.taskTemplate.findMany({
    where: { categoryId, isGate: true, active: true },
    select: { id: true },
  });
  if (gateTemplates.length === 0) return; // Không có cửa khóa nào → không cần khóa

  const gateIds = new Set(gateTemplates.map((t) => t.id));

  // Kiểm tra tất cả bước cửa khóa trong kỳ này đã SUBMITTED chưa
  const gateTasks = await tx.task.findMany({
    where: {
      customerId,
      period,
      categoryId,
      templateId: { in: [...gateIds] },
      deletedAt: null,
    },
    select: { id: true, status: true },
  });

  const allGatesApproved =
    gateTasks.length > 0 &&
    gateTasks.length === gateIds.size &&
    gateTasks.every((t) => t.status === "SUBMITTED");

  if (!allGatesApproved) return;

  const lockedAt = new Date().toISOString();
  const result = await tx.systemSetting.createMany({ data: { key: lockKey, value: lockedAt }, skipDuplicates: true });
  if (!result.count) return;
  await audit({
    userId, action: "ops.lockPeriod", entityType: "Period", entityId: [customerId, categoryId, period].join(":"),
    detail: { meta: { customerId, categoryId, period, lockedAt } },
  }, tx);
}

/**
 * Kiểm tra kỳ vận hành của task có bị khóa không.
 * Trả về true nếu đã khóa (không được phép sửa đổi).
 */
export async function isPeriodLocked(
  customerId: string | null | undefined,
  categoryId: string | null | undefined,
  period: string | null | undefined
): Promise<boolean> {
  if (!customerId || !categoryId || !period) return false;
  const lockKey = `lock:${customerId}:${categoryId}:${period}`;
  const setting = await prisma.systemSetting.findUnique({ where: { key: lockKey } });
  return setting !== null;
}

/**
 * Mở khóa kỳ vận hành (chỉ CEO được phép — dùng khi cần đính chính khẩn cấp).
 */
export async function unlockPeriod(
  actor: Actor,
  customerId: string,
  categoryId: string,
  period: string,
  reason: string
): Promise<void> {
  if (actor.role !== "CEO") {
    throw new ForbiddenError("Chỉ Ban giám đốc (CEO) được mở khóa kỳ vận hành");
  }
  const r = (reason ?? "").trim();
  if (!r) throw new ValidationError("Cần nhập lý do mở khóa");

  const lockKey = `lock:${customerId}:${categoryId}:${period}`;
  await prisma.systemSetting.deleteMany({ where: { key: lockKey } });

  await audit({
    userId: actor.userId,
    action: "ops.unlockPeriod",
    entityType: "Period",
    entityId: `${customerId}:${categoryId}:${period}`,
    detail: r.slice(0, 120),
  });
}

/**
 * Guard chung — gọi ở đầu MỌI hàm thay đổi task để:
 * 1. Chặn nếu cửa khóa giai đoạn chưa qua (gateBlocked).
 * 2. Chặn nếu kỳ vận hành đã bị khóa (isPeriodLocked).
 *
 * Trả về thông báo lỗi cụ thể để người dùng hiểu tại sao bị chặn.
 */
/**
 * Hoàn tác (revert) công việc — chỉ Reviewer/Manager/CEO mới được hoàn tác.
 * Chuyển trạng thái về TODO để làm lại, ghi nhận lý do và tạo bản ghi TaskRevert.
 */
export async function revertTask(actor: Actor, taskId: string, reason: string, submissionId?: string): Promise<void> {
  const r = (reason ?? "").trim();
  if (!r) throw new ValidationError("Vui lòng cung cấp lý do hoàn tác công việc");

  const t = await loadTaskForTimer(actor, taskId);

  if (!canApproveQc(actor, t)) {
    throw new ForbiddenError("Cần cấp duyệt độc lập để yêu cầu làm lại công việc.");
  }
  if (submissionId && t.status !== TaskStatus.REVIEW) throw new ConflictError("Lượt nộp đã thay đổi. Vui lòng mở lại hồ sơ.");

  // Task phải ở trạng thái REVIEW, DONE hoặc SUBMITTED
  if (
    t.status !== TaskStatus.REVIEW &&
    t.status !== TaskStatus.DONE &&
    t.status !== TaskStatus.SUBMITTED &&
    t.status !== TaskStatus.DELIVERED
  ) {
    throw new ValidationError("Chỉ hoàn tác công việc đang chờ duyệt, đã hoàn thành hoặc đã được phê duyệt");
  }

  // Chặn nếu kỳ vận hành đã khóa hoặc bị gate chặn
  await assertNotLocked(t);

  const now = new Date();

  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "tasks" WHERE id = ${taskId} FOR UPDATE`;
    if (submissionId) {
      const current = await tx.task.findUnique({ where: { id: taskId }, select: { status: true } });
      const latest = await tx.taskReviewSubmission.findFirst({ where: { taskId }, orderBy: { submittedAt: "desc" }, select: { id: true, approvedAt: true } });
      if (current?.status !== "REVIEW" || latest?.id !== submissionId || latest.approvedAt) throw new ConflictError("Lượt nộp đã thay đổi. Vui lòng mở lại hồ sơ.");
    }
    await tx.task.update({
      where: { id: taskId },
      data: {
        status: TaskStatus.TODO,
        completedAt: null,
        revertedAt: now,
        revertReason: r,
        revertedById: actor.userId,
      },
    });
    await tx.taskRevert.create({
      data: {
        taskId,
        revertedAt: now,
        revertReason: r,
        revertedById: actor.userId,
        metadata: { unlockedDeliverables: true },
      },
    });
    const handovers = await tx.taskHandover.findMany({ where: { taskId }, select: { deliverableIds: true } });
    const historicalIds = handovers.flatMap(record => getQcSnapshotIds(record.deliverableIds));
    await tx.taskDeliverable.updateMany({
      where: { taskId, deletedAt: null, id: { notIn: historicalIds } },
      data: { isLocked: false },
    });
    await tx.taskHandover.updateMany({ where: { taskId, invalidatedAt: null }, data: { invalidatedAt: now } });
    await recomputeParentStatus(t.parentTaskId, tx);
    await audit({ userId: actor.userId, action: "ops.revertTask", entityType: "Task", entityId: taskId, detail: r }, tx);
  });

  // Báo cho người được giao việc biết
  const target = t.executorId ?? t.assigneeId;
  if (target && target !== actor.userId) {
    await notify(target, {
      title: "Công việc bị yêu cầu làm lại (QC Reverted)",
      body: `Lý do: ${r.slice(0, 100)}`,
      link: `/tasks/${taskId}`,
      type: "TASK_REVERTED",
    });
  }


}

/** Tích chọn/bỏ tích checklist item con của task */
export async function toggleChecklistItem(actor: Actor, itemId: string, done: boolean): Promise<void> {
  const item = await prisma.taskChecklistItem.findUnique({
    where: { id: itemId },
    select: { taskId: true },
  });
  if (!item) throw new NotFoundError("Không tìm thấy đầu mục kiểm tra");

  const t = await loadTaskForTimer(actor, item.taskId);
  assertTaskAccess(actor, t, "write");
  await assertNotLocked(t);

  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "tasks" WHERE id = ${item.taskId} FOR UPDATE`;
    const current = await tx.task.findUnique({ where: { id: item.taskId }, select: { status: true } });
    if (!current || (current.status !== TaskStatus.TODO && current.status !== TaskStatus.IN_PROGRESS)) {
      throw new ValidationError("Chỉ sửa checklist của công việc Cần làm hoặc Đang làm.");
    }
    await tx.taskChecklistItem.update({ where: { id: itemId }, data: { done } });
  });

  await audit({
    userId: actor.userId,
    action: "ops.toggleChecklist",
    entityType: "Task",
    entityId: item.taskId,
    detail: done ? "Đã đánh dấu hoàn thành" : "Đã bỏ đánh dấu hoàn thành",
  });
}

/** Xóa một đầu mục checklist */
export async function deleteChecklistItem(actor: Actor, itemId: string): Promise<void> {
  const item = await prisma.taskChecklistItem.findUnique({
    where: { id: itemId },
    select: { id: true, title: true, taskId: true },
  });
  if (!item) throw new NotFoundError("Không tìm thấy đầu mục kiểm tra");

  const t = await loadTaskForTimer(actor, item.taskId);
  assertTaskAccess(actor, t, "write");
  await assertNotLocked(t);

  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "tasks" WHERE id = ${item.taskId} FOR UPDATE`;
    const current = await tx.task.findUnique({ where: { id: item.taskId }, select: { status: true } });
    if (!current || (current.status !== TaskStatus.TODO && current.status !== TaskStatus.IN_PROGRESS)) {
      throw new ValidationError("Chỉ sửa checklist của công việc Cần làm hoặc Đang làm.");
    }
    await tx.taskChecklistItem.delete({ where: { id: itemId } });
  });

  await audit({
    userId: actor.userId,
    action: "ops.deleteChecklistItem",
    entityType: "TaskChecklistItem",
    entityId: itemId,
    detail: `Xóa mục checklist: "${item.title}"`,
  });
}

export async function assertNotLocked(t: TaskTimerFields): Promise<void> {
  // Kiểm tra khóa kỳ vận hành trước (ưu tiên cao hơn)
  const locked = await isPeriodLocked(t.customerId, t.categoryId, t.period);
  if (locked) {
    throw new ValidationError(
      "Kỳ vận hành này đã được khóa sau khi phê duyệt. Liên hệ Ban giám đốc nếu cần đính chính."
    );
  }

  // Kiểm tra cửa khóa giai đoạn
  if (await gateBlocked(t)) {
    throw new ValidationError(
      "Cần hoàn thành và phê duyệt bước Cửa khóa của giai đoạn trước trước khi thao tác bước này."
    );
  }
}

/** Export gate config helpers để dùng ở tầng UI / Actions */
export { getGateConfig, setGateEnabled, setCategoryGateEnabled } from "./gate-config";

async function getStuckWorkWhere(userId: string, role: string) {
  const where: Prisma.TaskWhereInput = {
    deletedAt: null,
    status: "STUCK",
    // Chỉ lấy bước việc con hoặc công việc độc lập thực tế bị nghẽn; loại trừ Kỳ làm việc cha (tránh hiển thị rỗng "")
    OR: [
      { parentTaskId: { not: null } },
      { children: { none: {} } },
    ],
  };

  const andConditions: Prisma.TaskWhereInput[] = [];

  if (role === "CEO") {
    // CEO: Xem tất cả vướng mắc
  } else if (role === "MANAGER") {
    const subordinates = await getSubordinateUserIds(userId);
    const accessibleUserIds = [userId, ...subordinates];
    andConditions.push({
      OR: [
        { managerId: { in: accessibleUserIds } },
        { assigneeId: { in: accessibleUserIds } },
        { executorId: { in: accessibleUserIds } },
        { customer: { managerId: { in: accessibleUserIds } } },
        { customer: { assigneeId: { in: accessibleUserIds } } },
        { parentTask: { managerId: { in: accessibleUserIds } } },
        { parentTask: { assigneeId: { in: accessibleUserIds } } },
      ],
    });
  } else {
    const subordinates = await getSubordinateUserIds(userId);
    if (subordinates.length > 0) {
      const accessibleUserIds = [userId, ...subordinates];
      andConditions.push({
        OR: [
          { assigneeId: { in: accessibleUserIds } },
          { customer: { assigneeId: { in: accessibleUserIds } } },
          { parentTask: { assigneeId: { in: accessibleUserIds } } },
          { executorId: { in: accessibleUserIds } },
        ],
      });
    } else {
      andConditions.push({
        OR: [
          { executorId: userId },
          { assigneeId: userId, executorId: null },
          { customer: { assigneeId: userId } },
          { parentTask: { assigneeId: userId } },
        ],
      });
    }
  }

  if (andConditions.length > 0) {
    where.AND = andConditions;
  }

  return where;
}

type MobileWorkFilter = { period?: string; customerId?: string; q?: string };
const independentAdHoc: Prisma.TaskWhereInput = {
  parentTaskId: null,
  OR: [{ type: ADHOC_JOB }, { taskKind: "AD_HOC" }],
  children: { none: { deletedAt: null } },
};

function myMobileWorkWhere(userId: string, filters: MobileWorkFilter): Prisma.TaskWhereInput {
  return {
    deletedAt: null,
    OR: [{ executorId: userId }, { assigneeId: userId, executorId: null }],
    AND: [mobileWorkFilter(filters)],
  };
}

function mobileWorkFilter({ period, customerId, q }: MobileWorkFilter): Prisma.TaskWhereInput {
  const and: Prisma.TaskWhereInput[] = [];
  if (period && period !== "ALL") and.push({ OR: [{ period }, { period: null, parentTask: { period } }] });
  if (customerId === "INTERNAL") and.push({ customerId: null, OR: [{ parentTaskId: null }, { parentTask: { customerId: null } }] });
  else if (customerId) and.push({ OR: [{ customerId }, { customerId: null, parentTask: { customerId } }] });
  if (q) {
    const contains = { contains: q, mode: "insensitive" as const };
    and.push({ OR: [{ title: contains }, { templateCode: contains }, { customer: { name: contains } },
      { customer: { fileCode: contains } }, { parentTask: { title: contains } }, { parentTask: { customer: { name: contains } } }] });
  }
  return and.length ? { AND: and } : {};
}

export async function getStuckTasksForUser(userId: string, role: string, filters: MobileWorkFilter = {}) {
  const where = { AND: [await getStuckWorkWhere(userId, role), mobileWorkFilter(filters)] };
  const tasks = await prisma.task.findMany({
    where,
    include: {
      customer: {
        select: {
          id: true,
          name: true,
          fileCode: true,
        },
      },
      category: {
        select: {
          id: true,
          name: true,
          code: true,
        },
      },
      parentTask: {
        select: {
          id: true,
          title: true,
          customer: {
            select: { id: true, name: true, fileCode: true },
          },
          category: {
            select: { id: true, name: true, code: true },
          },
        },
      },
      reverts: {
        orderBy: { revertedAt: "desc" },
        take: 1,
      },
    },
    orderBy: {
      stuckAt: "asc",
    },
  });

  const nowMs = Date.now();
  return tasks.map((t) => {
    const cust = t.customer ?? t.parentTask?.customer ?? null;
    const cat = t.category ?? t.parentTask?.category ?? null;
    const latestRevert = t.reverts?.[0];
    const displayNote = (t.stuckNote && t.stuckNote.trim()) || latestRevert?.revertReason || t.revertReason || "Đang gặp vướng mắc cần hỗ trợ";

    return {
      id: t.id,
      title: t.title,
      period: t.period,
      status: t.status as "STUCK",
      templateCode: t.templateCode,
      isAdHoc: t.taskKind === "AD_HOC" || t.type === ADHOC_JOB || t.type === ADHOC_STEP || t.type === ADHOC_GROUP,
      stuckAt: t.stuckAt ? t.stuckAt.toISOString() : null,
      stuckNote: displayNote,
      stuckLevel: t.stuckLevel ?? "REVIEWER",
      customerId: t.customerId ?? t.parentTask?.customer?.id ?? null,
      customer: cust,
      category: cat,
      assigneeId: t.assigneeId,
      executorId: t.executorId,

      managerId: t.managerId,
      hoursStuck: t.stuckAt ? Math.floor((nowMs - t.stuckAt.getTime()) / (1000 * 60 * 60)) : 0,
    };
  });
}

export async function getMyWorkData(
  actor: Actor,
  period?: string,
  categoryId?: string,
  options: { includeCompleted?: boolean; includeOwnReview?: boolean; personalOnly?: boolean; customerId?: string; q?: string } = {}
) {
  const userId = actor.userId;

  const now = new Date();
  const currentPeriod = period?.trim() || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

  const assignmentConditions: Prisma.TaskWhereInput[] = [
    {
      executorId: userId,
      ...(options.includeCompleted
        ? {}
        : {
            OR: [
              { status: { notIn: ["DONE", "SUBMITTED", "DELIVERED"] } },
              { status: "DONE", requiresReview: true },
            ],
          }),
    },
    {
      assigneeId: userId,
      executorId: null,
      ...(options.includeCompleted
        ? {}
        : {
            OR: [
              { status: "TODO" },
              { status: "DONE", requiresReview: true },
            ],
          }),
    },
    {
      status: "REVIEW",
      OR: [
        { assigneeId: userId },

        { managerId: userId },
      ],
    },
  ];

  const taskWhere: Prisma.TaskWhereInput = {
    deletedAt: null,
    AND: [
      {
        OR: [
          { parentTaskId: { not: null } },
          independentAdHoc,
        ],
      },
      {
        OR: options.personalOnly ? assignmentConditions.slice(0, 2) : assignmentConditions,
      },
      mobileWorkFilter({ customerId: options.customerId, q: options.q }),
    ],
  };

  if (period && period !== "ALL") {
    taskWhere.period = period;
  }

  if (categoryId && categoryId !== "ALL") {
    taskWhere.categoryId = categoryId;
  }

  const [tasks, categories, customers, users] = await Promise.all([
    prisma.task.findMany({
      where: taskWhere,
      include: {
        customer: {
          select: { id: true, name: true, fileCode: true },
        },
        category: {
          select: { id: true, name: true, code: true },
        },
        assignee: {
          select: { id: true, name: true },
        },
        executor: {
          select: { id: true, name: true },
        },
        template: {
          select: { isGate: true, requiresReview: true, sortOrder: true },
        },
        checklist: {
          orderBy: { order: "asc" },
        },
        reverts: {
          orderBy: { revertedAt: "desc" },
          take: 5,
        },
      },
      orderBy: [
        { period: "desc" },
        { customerId: "asc" },
        { phase: "asc" },
        { dueAt: "asc" },
        { createdAt: "asc" },
      ],
    }),
    prisma.taskCategory.findMany({
      where: { active: true },
      orderBy: { order: "asc" },
      select: { id: true, name: true, code: true },
    }),
    prisma.customer.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true, fileCode: true },
    }),
    prisma.user.findMany({
      where: { deletedAt: null, active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, role: true },
    }),
  ]);

  const actionableTasks = tasks.filter((t) => {
    if (options.personalOnly && t.executorId !== userId && !(t.assigneeId === userId && !t.executorId)) {
      return false;
    }
    if (t.status === "REVIEW") {
      // Maker không được tự kiểm soát/duyệt việc của chính mình
      const isDirectMaker = (t.executorId ?? t.assigneeId) === userId;
      if (isDirectMaker) return options.includeOwnReview ?? false;

      return isTaskInReviewQueue(actor, t);
    }
    return true;
  });

  const parentIds = [...new Set(actionableTasks.map((t) => t.parentTaskId).filter((x): x is string => !!x))];
  const [gateConfig, gateTemplateIds, stagesEnforceGateByCats] = await Promise.all([
    getGateConfig(),
    getGateTemplateIds(),
    getStagesEnforceGateByCategories(categories.map((c) => c.id)),
  ]);

  const gateSteps = parentIds.length
    ? await prisma.task.findMany({
        where: {
          parentTaskId: { in: parentIds },
          deletedAt: null,
          OR: [
            { isGate: true },
            { templateId: { in: [...gateTemplateIds] } },
            { template: { isGate: true } },
          ],
        },
        select: { parentTaskId: true, phase: true, templateId: true, isGate: true, status: true, requiresReview: true },
      })
    : [];

  const gateDoneByJob = new Map<string, Record<number, boolean>>();
  const gateByJob = new Map<string, typeof gateSteps>();
  for (const g of gateSteps) {
    if (g.parentTaskId) {
      if (!gateByJob.has(g.parentTaskId)) gateByJob.set(g.parentTaskId, []);
      gateByJob.get(g.parentTaskId)!.push(g);
    }
  }
  for (const [jid, arr] of gateByJob) {
    gateDoneByJob.set(jid, computeGateDone(arr, gateTemplateIds));
  }

  const usersMap = new Map(users.map((u) => [u.id, u.name]));

  const mappedTasks = actionableTasks.map((t) => {
    const catId = t.categoryId;
    const gateEnabled = isGateEnabledForCategory(gateConfig, catId);
    const stageEnforceMap = catId ? stagesEnforceGateByCats.get(catId) : undefined;
    const isGateLocked = t.type === ADHOC_STEP && t.parentTaskId
      ? isAdHocStepLocked(t.phase ?? 1, gateByJob.get(t.parentTaskId) ?? [])
      : gateEnabled && t.parentTaskId
      ? phaseGateLocked(
          t.phase ?? 1,
          gateDoneByJob.get(t.parentTaskId) || {},
          stageEnforceMap
        )
      : false;

    const isAdHocTask =
      t.type === ADHOC_JOB ||
      t.type === ADHOC_STEP ||
      t.taskKind === "AD_HOC" ||
      t.taskKind === "AD_HOC_STEP";

    return {
      id: t.id,
      templateId: t.templateId,
      title: t.title,
      period: t.period,
      status: t.status,
      phase: t.phase ?? 1,
      templateCode: t.templateCode ?? (isAdHocTask ? "SỰ VỤ" : ""),
      sortOrder: t.type === ADHOC_STEP ? t.phase ?? 1 : t.template?.sortOrder ?? 9999,
      isExtra: isAdHocTask || (!t.templateCode && !t.templateId),
      createdAt: t.createdAt.toISOString(),
      benchmarkHours: t.benchmarkHours,
      actualHours: t.actualHours,
      startedAt: t.startedAt ? t.startedAt.toISOString() : null,
      completedAt: t.completedAt ? t.completedAt.toISOString() : null,
      dueAt: t.dueAt ? t.dueAt.toISOString() : null,
      pausedAt: t.pausedAt ? t.pausedAt.toISOString() : null,
      pausedSeconds: t.pausedSeconds,
      hoursCapped: t.hoursCapped,
      waitStartedAt: t.waitStartedAt ? t.waitStartedAt.toISOString() : null,
      waitNote: t.waitNote,
      stuckAt: t.stuckAt ? t.stuckAt.toISOString() : null,
      stuckNote: t.stuckNote,
      resolutionNote: t.resolutionNote,
      revertReason: t.revertReason,
      customerId: t.customerId,
      customerName: t.customer?.name ?? (isAdHocTask ? "Nội bộ" : "—"),
      customerCode: t.customer?.fileCode ?? (isAdHocTask ? "NB" : "—"),
      categoryId: t.categoryId,
      categoryName: t.category?.name ?? (isAdHocTask ? "Việc sự vụ" : "—"),
      categoryCode: t.category?.code ?? (isAdHocTask ? "SU_VU" : "—"),
      assigneeId: t.assigneeId,
      assigneeName: t.assignee?.name ?? null,
      executorId: t.executorId,

      reviewerName: t.managerId ? (usersMap.get(t.managerId) ?? null) : null,
      // isGate/requiresReview are snapshots captured at the time this task was
      // generated.  The template may subsequently be edited, but that must not
      // change the approval workflow of an in-flight task.
      isGate: t.isGate,
      requiresReview: t.requiresReview,
      canApproveQc: t.status === "REVIEW" && t.requiresReview && canApproveQc(actor, t),
    approverId: getDesignatedApproverId(t),
      canRevert:
        (t.status === "DONE" || t.status === "SUBMITTED" || t.status === "REVIEW") &&
        (canManageTask(actor.role) ||
          t.managerId === userId ||

          (t.assigneeId === userId && t.executorId !== userId)),
      prerequisiteTemplateId: t.prerequisiteTemplateId,
      isLocked: isGateLocked,
      checklist: t.checklist.map((c) => ({
        id: c.id,
        title: c.title,
        done: c.done,
        order: c.order,
      })),
      reverts: t.reverts.map((r) => ({
        id: r.id,
        reason: r.revertReason || "",
        createdAt: r.revertedAt ? r.revertedAt.toISOString() : new Date().toISOString(),
      })),
    };
  });

  // Sắp xếp các đầu việc chuẩn xác theo từng Khách hàng -> Gói dịch vụ -> Kỳ -> Giai đoạn -> Thứ tự quy trình (SOP sortOrder)
  mappedTasks.sort((a, b) => {
    if (a.period !== b.period) return (b.period || "").localeCompare(a.period || "");
    if (a.customerId !== b.customerId) return (a.customerId || "").localeCompare(b.customerId || "");
    if (a.categoryId !== b.categoryId) return (a.categoryId || "").localeCompare(b.categoryId || "");
    if (a.phase !== b.phase) return a.phase - b.phase;
    return compareSopTasks(a, b);
  });

  const doneCount = mappedTasks.filter(isStepComplete).length;
  const doingCount = mappedTasks.filter((t) => t.status === "IN_PROGRESS").length;
  const waitingCount = mappedTasks.filter((t) => t.status === "WAITING_DOCS").length;
  const stuckCount = mappedTasks.filter((t) => t.status === "STUCK").length;

  // Báo cáo mobile tính theo hạn trong tuần hiện tại tại Việt Nam, trên toàn bộ task cá nhân.
  const dayMs = 86_400_000;
  const todayInVietnam = new Date(now.getTime() + 7 * 3_600_000);
  const todayStart = Date.UTC(todayInVietnam.getUTCFullYear(), todayInVietnam.getUTCMonth(), todayInVietnam.getUTCDate()) - 7 * 3_600_000;
  const weekStart = todayStart - ((todayInVietnam.getUTCDay() + 6) % 7) * dayMs;
  const weekEnd = weekStart + 7 * dayMs;
  const weekTasks = mappedTasks.filter((task) =>
    (task.executorId === userId || (task.assigneeId === userId && !task.executorId)) &&
    task.dueAt && new Date(task.dueAt).getTime() >= weekStart && new Date(task.dueAt).getTime() < weekEnd
  );
  const weekSummary = options.includeCompleted ? {
    total: weekTasks.length,
    done: weekTasks.filter(isStepComplete).length,
    dueToday: weekTasks.filter((task) => task.dueAt && new Date(task.dueAt).getTime() >= todayStart && new Date(task.dueAt).getTime() < todayStart + dayMs && !isStepComplete(task)).length,
    review: weekTasks.filter((task) => task.status === TaskStatus.REVIEW).length,
  } : undefined;

  const reviewCandidates = await prisma.task.findMany({
    where: getReviewWorkWhere(actor),
    select: { executorId: true, assigneeId: true, managerId: true, parentTask: { select: { assigneeId: true, managerId: true } } },
  });
  const reviewCount = reviewCandidates.filter((task) => isTaskInReviewQueue(actor, task)).length;

  return {
    tasks: mappedTasks,
    categories,
    customers,
    users,
    currentPeriod,
    weekSummary,
    stats: {
      total: mappedTasks.length,
      done: doneCount,
      doing: doingCount,
      waiting: waitingCount,
      stuck: stuckCount,
      reviewCount,
    },
  };
}

function getReviewWorkWhere(actor: Actor) {
  const userId = actor.userId;
  const role = actor.role;

  const where: Prisma.TaskWhereInput = {
    deletedAt: null,
    status: "REVIEW",
    requiresReview: true,
  };

  if (role !== "CEO") {
    where.AND = [
      {
        OR: [
          { assigneeId: userId },
          { parentTask: { assigneeId: userId } },
          { managerId: userId },
          { parentTask: { managerId: userId } },


        ],
      },
    ];
  }

  return where;
}

type ReviewRoutingTask = {
  executorId: string | null; assigneeId: string | null; managerId: string | null;
  parentTask?: { assigneeId: string | null; managerId: string | null } | null;
};

function isTaskInReviewQueue(actor: Actor, task: ReviewRoutingTask) {
  return getDesignatedApproverId(task) === actor.userId && canApproveQc(actor, task);
}

export async function getReviewQueueData(actor: Actor, filters: MobileWorkFilter = {}, options: { includeOwn?: boolean } = {}) {
  const userId = actor.userId;
  const reviewWhere = getReviewWorkWhere(actor);
  const ownWhere: Prisma.TaskWhereInput = {
    deletedAt: null,
    status: "REVIEW",
    requiresReview: true,
    OR: [{ executorId: userId }, { assigneeId: userId, executorId: null }],
  };
  const where = { AND: [options.includeOwn ? { OR: [reviewWhere, ownWhere] } : reviewWhere, mobileWorkFilter(filters)] };
  const [tasks, users] = await Promise.all([
    prisma.task.findMany({
      where,
      include: {
        customer: { select: { id: true, name: true, fileCode: true } },
        category: { select: { id: true, name: true, code: true } },
        parentTask: {
          select: {
            id: true,
            managerId: true,
            assigneeId: true,
          },
        },
        assignee: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            department: { select: { name: true } },
            position: { select: { name: true } },
            employeeProfile: { select: { position: true, avatarKey: true } },
          },
        },
        checklist: { orderBy: { order: "asc" } },
        reviewSubmissions: { orderBy: { submittedAt: "desc" }, take: 1, select: { deliverableIds: true } },
        deliverables: {
          where: { deletedAt: null },
          include: { attachment: { select: { id: true, originalName: true } } },
        },
        reverts: { orderBy: { revertedAt: "desc" } },
      },
      orderBy: { completedAt: "desc" },
    }),
    prisma.user.findMany({
      where: { deletedAt: null, active: true },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        department: { select: { name: true } },
        position: { select: { name: true } },
        employeeProfile: { select: { position: true, avatarKey: true } },
      },
    }),
  ]);

  const visibleTasks = tasks.map((task) => ({
    task,
    submittedByMe: (task.executorId ?? task.assigneeId) === userId,
    canReview: isTaskInReviewQueue(actor, task),
  })).filter(({ canReview, submittedByMe }) => canReview || (options.includeOwn && submittedByMe));

  const usersMap = new Map(users.map((u) => [u.id, u.name]));
  const userDetailsMap = new Map(
    users.map((u) => [
      u.id,
      {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        department: u.department?.name ?? null,
        position: u.position?.name ?? u.employeeProfile?.position ?? null,
        avatarUrl: u.employeeProfile?.avatarKey ? `/api/files/${u.employeeProfile.avatarKey}` : null,
      },
    ])
  );

  return visibleTasks.map(({ task: t, submittedByMe, canReview }) => ({
    id: t.id,
    title: t.title,
    period: t.period ?? "",
    status: t.status,
    templateCode: t.templateCode ?? "",
    benchmarkHours: t.benchmarkHours,
    actualHours: t.actualHours,
    completedAt: t.completedAt ? t.completedAt.toISOString() : null,
    dueAt: t.dueAt ? t.dueAt.toISOString() : null,
    submittedByMe,
    canReview,
    customerId: t.customerId ?? "",
    customerName: t.customer?.name ?? "—",
    categoryName: t.category?.name ?? "—",
    assigneeName: t.assignee?.name ?? "—",
    assignee: t.assignee
      ? {
          id: t.assignee.id,
          name: t.assignee.name,
          email: t.assignee.email,
          role: t.assignee.role,
          department: t.assignee.department?.name ?? null,
          position: t.assignee.position?.name ?? t.assignee.employeeProfile?.position ?? null,
          avatarUrl: t.assignee.employeeProfile?.avatarKey ? `/api/files/${t.assignee.employeeProfile.avatarKey}` : null,
        }
      : null,
    reviewerName: usersMap.get(getDesignatedApproverId(t) ?? "") ?? "—",
    reviewer: userDetailsMap.get(getDesignatedApproverId(t) ?? "") ?? null,
    checklist: t.checklist,
    deliverables: t.deliverables.filter(item => getQcSnapshotIds(t.reviewSubmissions[0]?.deliverableIds).includes(item.id)).map((item) => ({
      id: item.id,
      type: item.type,
      title: item.title,
      url: item.url,
      attachmentId: item.attachment?.id ?? null,
      originalName: item.attachment?.originalName ?? null,
    })),
    reverts: t.reverts.map((r) => ({
      id: r.id,
      reason: r.revertReason || "",
      createdAt: r.revertedAt,
    })),
  }));
}

/** Việc mình đã gửi và việc được giao duyệt, với quyền thao tác riêng cho từng task. */
export async function getPendingWorkData(
  actor: Actor,
  access: { includeOwn: boolean; includeToReview: boolean },
  filters: MobileWorkFilter = {},
) {
  const [ownTasks, reviewTasks] = await Promise.all([
    access.includeOwn ? prisma.task.findMany({
      where: {
        deletedAt: null,
        parentTaskId: { not: null },
        status: TaskStatus.REVIEW,
        AND: [mobileWorkFilter(filters)],
        OR: [{ executorId: actor.userId }, { assigneeId: actor.userId, executorId: null }],
      },
      select: {
        id: true, title: true, status: true, period: true, dueAt: true, completedAt: true,
        customer: { select: { name: true } },
        category: { select: { name: true } },
        assignee: { select: { name: true } },
        checklist: { select: { done: true } },
      },
    }) : Promise.resolve([]),
    access.includeToReview ? getReviewQueueData(actor, filters) : Promise.resolve([]),
  ]);

  type PendingTask = {
    id: string; title: string; status: TaskStatus; period: string | null;
    customerName: string | null; categoryName: string | null; assigneeName: string | null;
    dueAt: string | null; completedAt: string | null;
    checklistCount: { total: number; done: number };
    submittedByMe: boolean; canReview: boolean;
  };
  const tasks = new Map<string, PendingTask>();
  for (const task of ownTasks) {
    tasks.set(task.id, {
      id: task.id, title: task.title, status: task.status, period: task.period,
      customerName: task.customer?.name ?? null, categoryName: task.category?.name ?? null,
      assigneeName: task.assignee?.name ?? null,
      dueAt: task.dueAt?.toISOString() ?? null, completedAt: task.completedAt?.toISOString() ?? null,
      checklistCount: { total: task.checklist.length, done: task.checklist.filter(item => item.done).length },
      submittedByMe: true, canReview: false,
    });
  }
  for (const task of reviewTasks) {
    tasks.set(task.id, {
      id: task.id, title: task.title, status: task.status, period: task.period,
      customerName: task.customerName, categoryName: task.categoryName, assigneeName: task.assigneeName,
      dueAt: task.dueAt, completedAt: task.completedAt,
      checklistCount: { total: task.checklist.length, done: task.checklist.filter(item => item.done).length },
      submittedByMe: tasks.get(task.id)?.submittedByMe ?? task.submittedByMe, canReview: true,
    });
  }
  return [...tasks.values()].sort((a, b) =>
    (b.completedAt ?? "").localeCompare(a.completedAt ?? "") || a.title.localeCompare(b.title, "vi")
  );
}

export async function getMobileWorkCounts(
  actor: Actor,
  access: { mine: boolean; board: boolean; review: boolean; stuck: boolean; manager: boolean },
  pendingAccess: { includeOwn: boolean; includeToReview: boolean },
  filters: MobileWorkFilter = {},
  groupByJob = false,
) {
  const { period, customerId, q } = filters;
  const ownWhere: Prisma.TaskWhereInput = {
    deletedAt: null, parentTaskId: { not: null },
    OR: [{ executorId: actor.userId }, { assigneeId: actor.userId, executorId: null }],
  };
  const pendingCount = async () => {
    // The routing rule compares inherited assignee/reviewer/manager IDs.
    // Fetch only these IDs, without task bodies, users, checklists or gate data.
    const candidates = pendingAccess.includeToReview ? await prisma.task.findMany({
      where: { AND: [getReviewWorkWhere(actor), mobileWorkFilter(filters)] },
      select: {
        id: true, executorId: true, assigneeId: true, managerId: true,
        parentTask: { select: { assigneeId: true, managerId: true } },
      },
    }) : [];
    const reviewIds = candidates.filter(task => isTaskInReviewQueue(actor, task)).map(task => task.id);
    return prisma.task.count({ where: {
      deletedAt: null, status: TaskStatus.REVIEW,
      AND: [mobileWorkFilter(filters)],
      OR: [...(pendingAccess.includeOwn ? [ownWhere] : []), { id: { in: reviewIds } }],
    } });
  };
  const jobs: [keyof typeof access, () => Promise<number>][] = [
    ["mine", async () => prisma.task.count({ where: groupByJob ? await mobileJobWhere(actor, "mine", filters) : {
      deletedAt: null,
      period: period && period !== "ALL" ? period : undefined,
      AND: [
        { OR: [{ parentTaskId: { not: null } }, independentAdHoc] },
        { OR: ownWhere.OR },
        mobileWorkFilter({ customerId, q }),
      ],
    } })],
    ["board", async () => prisma.task.count({ where: groupByJob ? await mobileJobWhere(actor, "board", filters) : await getKanbanWorkWhere(actor, filters) })],
    ["review", pendingCount],
    ["stuck", async () => prisma.task.count({ where: { AND: [await getStuckWorkWhere(actor.userId, actor.role), mobileWorkFilter(filters)] } })],
    ["manager", async () => prisma.task.count({ where: (await getManagerWorkWhere(actor, period, customerId, q)).where })],
  ];
  const enabled = jobs.filter(([section]) => access[section]);
  const results = await Promise.allSettled(enabled.map(([, count]) => count()));
  return Object.fromEntries(enabled.map(([section], index) => {
    const result = results[index];
    // A failed count must remain unknown, rather than claiming there are zero tasks.
    return [section, result.status === "fulfilled" ? result.value : null];
  }));
}

async function mobileJobWhere(actor: Actor, section: "mine" | "board", filters: MobileWorkFilter): Promise<Prisma.TaskWhereInput> {
  const scoped = section === "board" ? await getKanbanWorkWhere(actor, filters) : myMobileWorkWhere(actor.userId, filters);
  // The same assignment and search conditions cover both routes into the list.
  const independent = { ...scoped, parentTaskId: null };
  return {
    deletedAt: null, parentTaskId: null,
    OR: [
      { children: { some: scoped } },
      { AND: [independentAdHoc, independent] },
    ],
  };
}

export async function getMobileJobPage(actor: Actor, section: "mine" | "board", filters: MobileWorkFilter, page: number, limit: number) {
  const where = await mobileJobWhere(actor, section, filters);
  const [tasks, totalItems] = await prisma.$transaction([
    prisma.task.findMany({
      where, skip: (page - 1) * limit, take: limit,
      orderBy: [{ period: "desc" }, { dueAt: "asc" }, { id: "asc" }],
      select: {
        id: true, title: true, status: true, period: true, dueAt: true, requiresReview: true,
        startedAt: true, waitStartedAt: true, pausedAt: true, pausedSeconds: true,
        customer: { select: { name: true } }, category: { select: { name: true } },
        executor: { select: { name: true } }, assignee: { select: { name: true } },
        children: { where: { deletedAt: null }, select: { status: true, requiresReview: true } },
      },
    }),
    prisma.task.count({ where }),
  ], { isolationLevel: "RepeatableRead" });
  const serverNow = new Date().toISOString();
  const now = new Date(serverNow);
  const todayInVietnam = new Date(now.getTime() + 7 * 3_600_000);
  const dayMs = 86_400_000;
  const todayStart = Date.UTC(todayInVietnam.getUTCFullYear(), todayInVietnam.getUTCMonth(), todayInVietnam.getUTCDate()) - 7 * 3_600_000;
  const weekStart = todayStart - ((todayInVietnam.getUTCDay() + 6) % 7) * dayMs;
  const weekTasks = section === "mine" && page === 1 ? await prisma.task.findMany({
    where: {
      AND: [myMobileWorkWhere(actor.userId, filters), { OR: [{ parentTaskId: { not: null } }, independentAdHoc] }],
      dueAt: { gte: new Date(weekStart), lt: new Date(weekStart + 7 * dayMs) },
    },
    select: { dueAt: true, status: true, requiresReview: true },
  }) : null;
  return {
    items: tasks.map(({ children, customer, category, assignee, executor, ...task }) => ({
      ...task, serverNow, customerName: customer?.name, categoryName: category?.name,
      assigneeName: (children.length ? assignee : executor ?? assignee)?.name,
      stepProgress: children.length ? { total: children.length, done: children.filter(isStepComplete).length } : undefined,
    })),
    pagination: { page, limit, totalItems, totalPages: Math.ceil(totalItems / limit) },
    ...(weekTasks && { weekSummary: {
      total: weekTasks.length, done: weekTasks.filter(isStepComplete).length,
      dueToday: weekTasks.filter(task => task.dueAt && task.dueAt.getTime() >= todayStart &&
        task.dueAt.getTime() < todayStart + dayMs && !isStepComplete(task)).length,
      review: weekTasks.filter(task => task.status === "REVIEW").length,
    } }),
  };
}

async function getManagerWorkWhere(actor: Actor, period?: string, customerId?: string, q?: string) {
  const now = new Date();
  const targetPeriod = period?.trim() || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

  const where: Prisma.TaskWhereInput = {
    deletedAt: null,
    parentTaskId: null,
    ...mobileWorkFilter({ period: targetPeriod, customerId, q }),
  };

  if (actor.role !== "CEO") {
    const subordinates = await getSubordinateUserIds(actor.userId);
    const accessibleUserIds = [actor.userId, ...subordinates];
    where.OR = [
      { managerId: { in: accessibleUserIds } },
      { assigneeId: { in: accessibleUserIds } },
      { executorId: { in: accessibleUserIds } },
      { customer: { managerId: { in: accessibleUserIds } } },
      { customer: { assigneeId: { in: accessibleUserIds } } },
    ];
  }

  return { where, targetPeriod };
}

export async function getManagerDashboardData(actor: Actor, period?: string, customerId?: string, q?: string) {
  const { where, targetPeriod } = await getManagerWorkWhere(actor, period, customerId, q);
  const parentTasks = await prisma.task.findMany({
    where,
    include: {
      customer: { select: { id: true, name: true } },
      category: { select: { id: true, name: true } },
      children: {
        where: { deletedAt: null },
        select: { id: true, status: true, requiresReview: true, benchmarkHours: true, actualHours: true, assigneeId: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const categories = await prisma.taskCategory.findMany({
    where: { active: true },
    select: { id: true, name: true, code: true },
  });

  const users = await prisma.user.findMany({
    where: { deletedAt: null, active: true },
    select: { id: true, name: true, role: true },
  });

  const categoryStats = categories.map((cat) => {
    const catParents = parentTasks.filter((pt) => pt.categoryId === cat.id);
    const allSubs = catParents.flatMap((pt) => pt.children);
    const doneSubs = allSubs.filter(isStepComplete);
    const doingSubs = allSubs.filter((s) => s.status === "IN_PROGRESS");
    const waitingSubs = allSubs.filter((s) => s.status === "WAITING_DOCS");
    const stuckSubs = allSubs.filter((s) => s.status === "STUCK");
    const reviewSubs = allSubs.filter((s) => s.status === "REVIEW");

    return {
      categoryId: cat.id,
      categoryName: cat.name,
      categoryCode: cat.code,
      totalParents: catParents.length,
      totalSubs: allSubs.length,
      doneSubs: doneSubs.length,
      doingSubs: doingSubs.length,
      waitingSubs: waitingSubs.length,
      stuckSubs: stuckSubs.length,
      reviewSubs: reviewSubs.length,
      progressPercent: allSubs.length > 0 ? Math.round((doneSubs.length / allSubs.length) * 100) : 0,
    };
  });

  const userStats = users.map((u) => {
    const userSubs = parentTasks.flatMap((pt) => pt.children.filter((s) => s.assigneeId === u.id));
    const doneSubs = userSubs.filter(isStepComplete);
    const doingSubs = userSubs.filter((s) => s.status === "IN_PROGRESS");
    const waitingSubs = userSubs.filter((s) => s.status === "WAITING_DOCS");
    const stuckSubs = userSubs.filter((s) => s.status === "STUCK");
    const reviewSubs = userSubs.filter((s) => s.status === "REVIEW");

    return {
      userId: u.id,
      userName: u.name,
      userRole: u.role,
      totalTasks: userSubs.length,
      doneTasks: doneSubs.length,
      doingTasks: doingSubs.length,
      waitingTasks: waitingSubs.length,
      stuckTasks: stuckSubs.length,
      reviewTasks: reviewSubs.length,
    };
  });

  return {
    period: targetPeriod,
    totalParents: parentTasks.length,
    categoryStats,
    userStats,
  };
}

async function getKanbanWorkWhere(
  actor: Actor,
  filters: {
    q?: string;
    customerId?: string;
    categoryId?: string;
    period?: string;
    assigneeId?: string;
    status?: string;
    from?: string;
    to?: string;
  }
) {
  const userId = actor.userId;
  const role = actor.role;

  const taskWhere: Prisma.TaskWhereInput = {
    deletedAt: null,
    parentTaskId: { not: null }, // Lấy các bước con tác nghiệp
    AND: [
      mobileWorkFilter({ customerId: filters.customerId }),
      // Bóc tách việc đặc thù: Loại bỏ XUAT_HOA_DON và ANNUAL_FILING khỏi bảng định kỳ
      {
        OR: [
          { type: null },
          { type: { notIn: ["ANNUAL_FILING", "XUAT_HOA_DON"] } },
        ],
      },
      {
        OR: [
          { parentTask: null },
          { parentTask: { type: null } },
          { parentTask: { type: { notIn: ["ANNUAL_FILING", "XUAT_HOA_DON"] } } },
        ],
      },
    ],
  };

  // Scoping theo ma trận 4 cấp bậc: CEO (all), Manager (team full), Phụ trách (full khách mình), Người thực hiện (chỉ việc được giao)
  if (role === "CEO") {
    // CEO: Toàn quyền xem toàn bộ Kanban
  } else if (role === "MANAGER") {
    const subordinates = await getSubordinateUserIds(userId);
    const accessibleUserIds = [userId, ...subordinates];
    taskWhere.OR = [
      { managerId: { in: accessibleUserIds } },
      { assigneeId: { in: accessibleUserIds } },
      { executorId: { in: accessibleUserIds } },

      { parentTask: { managerId: { in: accessibleUserIds } } },
      { parentTask: { assigneeId: { in: accessibleUserIds } } },
      {
        managerId: null,
        parentTask: { managerId: null },
        OR: [
          { customer: { managerId: { in: accessibleUserIds } } },
          { customer: { assigneeId: { in: accessibleUserIds } } },
        ],
      },
    ];
  } else {
    const subordinates = await getSubordinateUserIds(userId);
    if (subordinates.length > 0) {
      const accessibleUserIds = [userId, ...subordinates];
      taskWhere.OR = [
        { assigneeId: { in: accessibleUserIds } },
        { customer: { assigneeId: { in: accessibleUserIds } } },
        { parentTask: { assigneeId: { in: accessibleUserIds } } },
        { executorId: { in: accessibleUserIds } },
      ];
    } else {
      taskWhere.OR = [
        { executorId: userId },
        { assigneeId: userId, executorId: null },
        { customer: { assigneeId: userId } },
        { parentTask: { assigneeId: userId } },
      ];
    }
  }

  // Filter: Title / Customer Search
  if (filters.q) {
    const qStr = filters.q.trim();
    taskWhere.AND = [
      ...(taskWhere.AND ? (Array.isArray(taskWhere.AND) ? taskWhere.AND : [taskWhere.AND]) : []),
      {
        OR: [
          { title: { contains: qStr, mode: "insensitive" } },
          { templateCode: { contains: qStr, mode: "insensitive" } },
          { customer: { name: { contains: qStr, mode: "insensitive" } } },
          { customer: { fileCode: { contains: qStr, mode: "insensitive" } } },
          { parentTask: { title: { contains: qStr, mode: "insensitive" } } },
        ],
      },
    ];
  }

  // Filter: SOP Category
  if (filters.categoryId && filters.categoryId !== "ALL") {
    taskWhere.AND = [
      ...(taskWhere.AND ? (Array.isArray(taskWhere.AND) ? taskWhere.AND : [taskWhere.AND]) : []),
      {
        OR: [
          { categoryId: filters.categoryId },
          { parentTask: { categoryId: filters.categoryId } },
        ],
      },
    ];
  }

  // Filter: Period (Retain ongoing one-off tasks across periods)
  if (filters.period && filters.period !== "ALL") {
    const periodCondition: Prisma.TaskWhereInput = {
      OR: [
        { period: filters.period },
        { parentTask: { period: filters.period } },
        {
          taskKind: "VU_VIEC",
          status: { notIn: [TaskStatus.DONE, TaskStatus.SUBMITTED, TaskStatus.DELIVERED] },
        },
        {
          customerService: {
            OR: [
              { billingCycle: "VU_VIEC" },
              { workFrequency: "VU_VIEC" },
            ],
          },
          status: { notIn: [TaskStatus.DONE, TaskStatus.SUBMITTED, TaskStatus.DELIVERED] },
        },
      ],
    };
    taskWhere.AND = [
      ...(taskWhere.AND ? (Array.isArray(taskWhere.AND) ? taskWhere.AND : [taskWhere.AND]) : []),
      periodCondition,
    ];
  }

  // Filter: Assignee
  if (filters.assigneeId) {
    taskWhere.AND = [
      ...(taskWhere.AND ? (Array.isArray(taskWhere.AND) ? taskWhere.AND : [taskWhere.AND]) : []),
      {
        OR: [
          { assigneeId: filters.assigneeId },
          { executorId: filters.assigneeId },
        ],
      },
    ];
  }

  // Filter: Status
  if (filters.status) {
    taskWhere.status = filters.status as TaskStatus;
  }

  // Filter: Due Date Range
  if (filters.from || filters.to) {
    const dueFilter: Prisma.DateTimeFilter = {};
    if (filters.from) dueFilter.gte = new Date(filters.from);
    if (filters.to) dueFilter.lte = new Date(filters.to);
    taskWhere.dueAt = dueFilter;
  }

  return taskWhere;
}

export async function getKanbanWorkData(actor: Actor, filters: Parameters<typeof getKanbanWorkWhere>[1]) {
  const taskWhere = await getKanbanWorkWhere(actor, filters);
  const [tasks, categories, customers, users, gateConfig, gateTemplateIds] = await Promise.all([
    prisma.task.findMany({
      where: taskWhere,
      include: {
        customer: { select: { id: true, name: true, fileCode: true } },
        category: { select: { id: true, name: true, code: true } },
        parentTask: {
          select: {
            id: true,
            title: true,
            customerId: true,
            categoryId: true,
            period: true,
            assigneeId: true,
            managerId: true,
          },
        },
        assignee: { select: { id: true, name: true } },
        executor: { select: { id: true, name: true } },
        template: { select: { id: true, code: true, isGate: true } },
        checklist: {
          orderBy: { order: "asc" },
          select: { id: true, title: true, done: true, order: true },
        },
        reverts: {
          orderBy: { revertedAt: "desc" },
          take: 5,
          select: { id: true, revertReason: true, revertedAt: true },
        },
      },
      orderBy: [
        { period: "desc" },
        { customerId: "asc" },
        { phase: "asc" },
        { dueAt: "asc" },
      ],
    }),
    prisma.taskCategory.findMany({
      where: { active: true },
      orderBy: { order: "asc" },
      select: { id: true, name: true, code: true },
    }),
    prisma.customer.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true, fileCode: true },
    }),
    prisma.user.findMany({
      where: { deletedAt: null, active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, role: true },
    }),
    getGateConfig(),
    getGateTemplateIds(),
  ]);

  // Tính toán ma trận Gate cho các task cha
  const parentIds = [...new Set(tasks.map((t) => t.parentTaskId).filter((x): x is string => !!x))];

  const gateSteps = parentIds.length
    ? await prisma.task.findMany({
        where: {
          parentTaskId: { in: parentIds },
          OR: [{ isGate: true }, { templateId: { in: [...gateTemplateIds] } }],
          deletedAt: null,
        },
        select: { parentTaskId: true, phase: true, templateId: true, status: true, isGate: true, requiresReview: true },
      })
    : [];

  const gateDoneByJob = new Map<string, Record<number, boolean>>();
  const gateByJob = new Map<string, typeof gateSteps>();
  for (const g of gateSteps) {
    if (g.parentTaskId) {
      if (!gateByJob.has(g.parentTaskId)) gateByJob.set(g.parentTaskId, []);
      gateByJob.get(g.parentTaskId)!.push(g);
    }
  }
  for (const [jid, arr] of gateByJob) {
    gateDoneByJob.set(jid, computeGateDone(arr, gateTemplateIds));
  }

  // Kiểm tra khóa kỳ vận hành
  const lockKeys = tasks.map((pt) => {
    const custId = pt.customerId || pt.parentTask?.customerId;
    const catId = pt.categoryId || pt.parentTask?.categoryId;
    const period = pt.period || pt.parentTask?.period;
    return `lock:${custId}:${catId}:${period}`;
  });
  const lockSettings = await prisma.systemSetting.findMany({
    where: { key: { in: lockKeys } },
    select: { key: true },
  });
  const lockedKeysSet = new Set(lockSettings.map((s) => s.key));

  const usersMap = new Map(users.map((u) => [u.id, u.name]));

  // Lấy cấu hình enforcePrevGate của từng giai đoạn theo các danh mục có trong bảng
  const allCatIds = [
    ...new Set(
      tasks
        .map((pt) => pt.categoryId || pt.parentTask?.categoryId)
        .filter((x): x is string => !!x)
    ),
  ];
  const stagesEnforceGateByCats = await getStagesEnforceGateByCategories(allCatIds);

  const mappedTasks = tasks.map((t) => {
    const custId = t.customerId || t.parentTask?.customerId;
    const catId = t.categoryId || t.parentTask?.categoryId;
    const period = t.period || t.parentTask?.period;
    const lockKey = `lock:${custId}:${catId}:${period}`;
    const isPeriodLocked = lockedKeysSet.has(lockKey);

    const gateEnabled = isGateEnabledForCategory(gateConfig, catId ?? null);
    const stageEnforceMap = catId ? stagesEnforceGateByCats.get(catId) : undefined;
    const isGateLocked = t.type === ADHOC_STEP && t.parentTaskId
      ? isAdHocStepLocked(t.phase ?? 1, gateByJob.get(t.parentTaskId) ?? [])
      : gateEnabled && t.parentTaskId
      ? phaseGateLocked(t.phase ?? 1, gateDoneByJob.get(t.parentTaskId) || {}, stageEnforceMap)
      : false;

    const isLocked = isPeriodLocked || isGateLocked;

    return {
      id: t.id,
      title: t.title,
      period: period ?? null,
      status: t.status,
      phase: t.phase ?? 1,
      templateCode: t.templateCode ?? t.template?.code ?? "SOP",
      benchmarkHours: t.benchmarkHours,
      actualHours: t.actualHours,
      startedAt: t.startedAt ? t.startedAt.toISOString() : null,
      completedAt: t.completedAt ? t.completedAt.toISOString() : null,
      dueAt: t.dueAt ? t.dueAt.toISOString() : null,
      pausedAt: t.pausedAt ? t.pausedAt.toISOString() : null,
      pausedSeconds: t.pausedSeconds,
      waitStartedAt: t.waitStartedAt?.toISOString() ?? null,
      hoursCapped: t.hoursCapped,
      waitNote: t.waitNote,
      stuckNote: t.stuckNote,
      resolutionNote: t.resolutionNote,
      revertReason: t.revertReason,
      customerId: custId ?? null,
      customerName: t.customer?.name ?? "—",
      customerCode: t.customer?.fileCode ?? "—",
      categoryId: catId ?? null,
      categoryName: t.category?.name ?? "—",
      categoryCode: t.category?.code ?? "—",
      assigneeId: t.assigneeId,
      assigneeName: t.assignee?.name ?? null,

      reviewerName: t.managerId ? (usersMap.get(t.managerId) ?? null) : null,
      isGate: t.isGate,
      requiresReview: t.requiresReview,
      canApproveQc: t.status === "REVIEW" && t.requiresReview && canApproveQc(actor, t),
    approverId: getDesignatedApproverId(t),
      isLocked,
      checklist: t.checklist.map((c) => ({
        id: c.id,
        title: c.title,
        done: c.done,
        order: c.order,
      })),
      reverts: t.reverts.map((r) => ({
        id: r.id,
        reason: r.revertReason || "Yêu cầu làm lại",
        createdAt: r.revertedAt ? r.revertedAt.toISOString() : new Date().toISOString(),
      })),
    };
  });

  return {
    tasks: mappedTasks,
    categories,
    customers,
    users,
  };
}

/**
 * Tải thông tin chi tiết đầy đủ của một công việc (dành cho TaskDetailDrawer/TaskPanel)
 */
export async function getTaskDetailFull(actor: Actor, taskId: string) {
  const t = await prisma.task.findFirst({
    where: { id: taskId, deletedAt: null },
    include: {
      customer: { select: { id: true, name: true, taxCode: true, fileCode: true, managerId: true, assigneeId: true, executorId: true } },
      parentTask: {
        select: {
          id: true,
          title: true,
          managerId: true,
          assigneeId: true,
          executorId: true,
          customer: { select: { managerId: true, assigneeId: true, executorId: true } },
        },
      },
      category: { select: { id: true, name: true, code: true } },
      stage: { select: { id: true, name: true } },
      template: { select: { id: true, code: true, name: true, benchmarkHours: true, isGate: true } },
      manager: { select: { id: true, name: true } },
      assignee: { select: { id: true, name: true } },
      executor: { select: { id: true, name: true } },
      checklist: { orderBy: { order: "asc" } },
      deliverables: {
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
        include: { attachment: { select: { id: true, originalName: true, contentType: true, size: true } } },
      },
      reverts: {
        orderBy: { revertedAt: "desc" },
      },
      comments: {
        orderBy: { createdAt: "asc" },
        include: { user: { select: { id: true, name: true } } },
      },
      children: {
        where: { deletedAt: null },
        orderBy: [{ phase: "asc" }, { createdAt: "asc" }],
        include: {
          assignee: { select: { id: true, name: true } },
          executor: { select: { id: true, name: true } },
          template: { select: { id: true, code: true, isGate: true } },
          checklist: { select: { id: true, done: true, isRequired: true } },
        },
      },
    },
  });

  if (!t) throw new NotFoundError("Không tìm thấy công việc");

  const subordinates = actor.role === "CEO" ? [] : await getSubordinateUserIds(actor.userId);
  assertTaskAccess(actor, t, "read", subordinates);

  // Lock status check
  const lockKey = `lock:${t.customerId}:${t.categoryId}:${t.period}`;
  const lockSetting = await prisma.systemSetting.findUnique({ where: { key: lockKey } });
  const isLocked = !!lockSetting || (!!t.parentTaskId && await gateBlocked(t));

  const [gateConfig, gateTemplateIds, stageEnforceGateMap] = await Promise.all([
    getGateConfig(),
    getGateTemplateIds(),
    getStageEnforceGateMap(t.categoryId),
  ]);
  const gateEnabled = isGateEnabledForCategory(gateConfig, t.categoryId);
  const gateDone = computeGateDone(
    t.children.map((c) => ({
      phase: c.phase,
      templateId: c.templateId,
      isGate: c.isGate,
      requiresReview: c.requiresReview,
      status: c.status,
    })),
    gateTemplateIds
  );

  const usersMap = new Map(
    (
      await prisma.user.findMany({
        where: { deletedAt: null, active: true },
        select: { id: true, name: true },
      })
    ).map((u) => [u.id, u.name])
  );

  const canManage = canManageTask(actor.role) || actor.userId === t.managerId || actor.userId === t.assigneeId;
  let canComment = true;
  try { assertTaskAccess(actor, t, "write", subordinates); }
  catch (error) {
    if (!(error instanceof ForbiddenError)) throw error;
    canComment = false;
  }

  const formattedSteps = t.children.map((c) => {
    const blockedByGate = t.type === ADHOC_JOB ? findAdHocBlockingStep(c.phase ?? 1, t.children)?.title : undefined;
    const isGateLocked = t.type === ADHOC_JOB
      ? Boolean(blockedByGate)
      : gateEnabled && phaseGateLocked(c.phase ?? 1, gateDone, stageEnforceGateMap);
    const stepLocked = isLocked || isGateLocked;

    return {
      id: c.id,
      title: c.title,
      phase: c.phase ?? 1,
      status: c.status,
      templateCode: c.templateCode ?? c.template?.code ?? "STEP",
      benchmarkHours: c.benchmarkHours,
      actualHours: c.actualHours,
      startedAt: c.startedAt ? c.startedAt.toISOString() : null,
      completedAt: c.completedAt ? c.completedAt.toISOString() : null,
      dueAt: c.dueAt ? c.dueAt.toISOString() : null,
      assigneeName: c.assignee?.name ?? null,
      executorId: c.executorId,
      executorName: c.executor?.name ?? null,
      isGate: c.isGate,
      requiresReview: c.requiresReview,
      isLocked: stepLocked,
      blockedByGate,
      stuckNote: c.stuckNote,
      waitNote: c.waitNote,
      pausedAt: c.pausedAt ? c.pausedAt.toISOString() : null,
      pausedSeconds: c.pausedSeconds ?? 0,
      hoursCapped: c.hoursCapped ?? false,
      checklistCount: c.checklist?.length ?? 0,
      checklistDoneCount: c.checklist?.filter((ck) => ck.done).length ?? 0,
    };
  });

  const formattedChecklist = t.checklist.map((c) => ({
    id: c.id,
    title: c.title,
    isRequired: c.isRequired,
    done: c.done,
    order: c.order,
    dueAt: c.dueAt ? c.dueAt.toISOString() : null,
  }));

  const formattedReverts = t.reverts.map((r) => ({
    id: r.id,
    reason: r.revertReason || "Yêu cầu làm lại",
    createdAt: r.revertedAt ? r.revertedAt.toISOString() : new Date().toISOString(),
  }));

  const formattedComments = t.comments.map((cm) => ({
    id: cm.id,
    body: cm.body,
    createdAt: cm.createdAt.toISOString(),
    user: cm.user ? { id: cm.user.id, name: cm.user.name } : { id: "", name: "Hệ thống" },
  }));

  const formattedDeliverables = t.deliverables.map((d) => ({
    id: d.id,
    type: d.type,
    title: d.title,
    url: d.url,
    note: d.note,
    isFinal: d.isFinal,
    isLocked: d.isLocked,
    attachmentId: d.attachment?.id ?? null,
    originalName: d.attachment?.originalName ?? null,
    contentType: d.attachment?.contentType ?? null,
    size: d.attachment?.size ?? null,
    createdAt: d.createdAt.toISOString(),
  }));

  return {
    id: t.id,
    title: t.title,
    type: t.type,
    period: t.period ?? "",
    status: t.status,
    phase: t.phase ?? 1,
    templateCode: t.templateCode ?? t.template?.code ?? "",
    benchmarkHours: t.benchmarkHours,
    actualHours: t.actualHours,
    startedAt: t.startedAt ? t.startedAt.toISOString() : null,
    pausedAt: t.pausedAt ? t.pausedAt.toISOString() : null,
    pausedSeconds: t.pausedSeconds ?? 0,
    hoursCapped: t.hoursCapped ?? false,
    completedAt: t.completedAt ? t.completedAt.toISOString() : null,
    dueAt: t.dueAt ? t.dueAt.toISOString() : null,
    note: t.note,
    stuckNote: t.stuckNote,
    waitNote: t.waitNote,
    revertReason: t.revertReason,
    parentTaskId: t.parentTaskId,
    waitStartedAt: t.waitStartedAt?.toISOString() ?? null,
    stuckAt: t.stuckAt?.toISOString() ?? null,
    autoPaused: t.autoPaused,
    customerId: t.customerId,
    customerName: t.customer?.name ?? "—",
    customerCode: t.customer?.fileCode ?? t.customer?.taxCode ?? "—",
    categoryId: t.categoryId,
    categoryName: t.category?.name ?? "—",
    categoryCode: t.category?.code ?? "—",
    managerId: t.managerId,
    managerName: t.manager?.name ?? null,
    assigneeId: t.assigneeId,
    assigneeName: t.assignee?.name ?? null,
    executorId: t.executorId,
    executorName: t.executor?.name ?? null,

    reviewerName: t.managerId ? (usersMap.get(t.managerId) ?? null) : null,
    isGate: t.isGate,
    requiresReview: t.requiresReview,
    isLocked,
    canManage,
    canComment,
    canApproveQc: t.status === "REVIEW" && t.requiresReview && canApproveQc(actor, t),
    approverId: getDesignatedApproverId(t),
    steps: formattedSteps,
    activity: await readTaskActivity([taskId, ...t.children.map((child) => child.id)]),
    checklist: formattedChecklist,
    reverts: formattedReverts,
    comments: formattedComments,
    deliverables: formattedDeliverables,
  };
}

/**
 * Đăng bình luận / trao đổi nội bộ trên công việc
 */
export async function addTaskComment(actor: Actor, taskId: string, body: string) {
  const trimmed = (body ?? "").trim();
  if (!trimmed) throw new ValidationError("Nội dung bình luận không được để trống");

  const t = await prisma.task.findFirst({
    where: { id: taskId, deletedAt: null },
    select: {
      id: true,
      title: true,
      managerId: true,
      assigneeId: true,
      executorId: true,
      customer: { select: { managerId: true, assigneeId: true, executorId: true } },
      parentTask: {
        select: {
          managerId: true,
          assigneeId: true,
          executorId: true,
          customer: { select: { managerId: true, assigneeId: true } },
        },
      },
    },
  });

  if (!t) throw new NotFoundError("Không tìm thấy công việc");

  const subordinates = actor.role === "CEO" ? [] : await getSubordinateUserIds(actor.userId);
  assertTaskAccess(actor, t, "write", subordinates);

  const comment = await prisma.taskComment.create({
    data: {
      taskId,
      userId: actor.userId,
      body: trimmed,
    },
    include: {
      user: { select: { id: true, name: true } },
    },
  });

  const targets = [t.managerId, t.assigneeId, t.executorId].filter(
    (uid): uid is string => !!uid && uid !== actor.userId
  );

  for (const uid of [...new Set(targets)]) {
    await notify(uid, {
      title: `Bình luận mới về: ${t.title}`,
      body: trimmed.slice(0, 120),
      link: `/work?taskId=${taskId}`,
      type: "TASK_COMMENTED",
    });
  }

  await audit({
    userId: actor.userId,
    action: "ops.addTaskComment",
    entityType: "Task",
    entityId: taskId,
    detail: trimmed.slice(0, 100),
  });

  return {
    id: comment.id,
    body: comment.body,
    createdAt: comment.createdAt.toISOString(),
    user: comment.user,
  };
}

/** Nộp task vào QC cùng snapshot deliverables; lock snapshot trong lúc chờ duyệt. */
export async function submitTaskForReview(
  actor: Actor,
  taskId: string,
  deliverableIds?: string[],
  submissionNote?: string,
  evidenceLink?: { url: string; title: string },
) {
  const t = await loadTaskForTimer(actor, taskId);
  if (await gateBlocked(t)) throw new ValidationError("Cần hoàn thành bước khóa trước khi nộp QC");
  if (t.status !== TaskStatus.DONE && t.status !== TaskStatus.IN_PROGRESS) {
    throw new ValidationError("Chỉ có thể nộp hồ sơ QC sau khi công việc đã hoàn thành");
  }
  const isQcTask = t.requiresReview;
  if (!isQcTask) throw new ValidationError("Đầu việc này không được cấu hình kiểm duyệt QC");
  if (!getDesignatedApproverId(t)) throw new ValidationError("Chưa cấu hình cấp duyệt độc lập cho công việc này");
  if (approvalRoles(t).executorId !== actor.userId) {
    throw new ForbiddenError("Chỉ người thực hiện được nộp hồ sơ QC của công việc này");
  }
  const incomplete = await prisma.taskChecklistItem.findFirst({
    where: { taskId, isRequired: true, done: false }, select: { title: true },
  });
  if (incomplete) throw new ValidationError(`Checklist bắt buộc '${incomplete.title}' chưa hoàn thành`);
  const candidates = await prisma.taskDeliverable.findMany({
    where: { taskId, deletedAt: null, ...(deliverableIds?.length ? { id: { in: deliverableIds } } : { isFinal: true }) },
    select: { id: true },
  });
  const ids = candidates.map((item) => item.id);
  if (ids.length === 0 && !evidenceLink) throw new ValidationError("Cần ít nhất một sản phẩm hoặc liên kết trước khi nộp QC");
  if (deliverableIds?.length && ids.length !== new Set(deliverableIds).size) throw new ValidationError("Có deliverable không thuộc công việc này hoặc đã bị xóa");
  const now = new Date();
  const timer = t.type === ADHOC_STEP && t.status === "IN_PROGRESS" && t.startedAt
    ? applyCap((t.revertedAt ? t.actualHours ?? 0 : 0) + sessionHours({
        startedAt: t.startedAt, now, pausedSeconds: t.pausedSeconds ?? 0,
        waitStartedAt: t.waitStartedAt, pausedAt: t.pausedAt,
      }), t.benchmarkHours)
    : null;
  const submission = await prisma.$transaction(async (tx) => {
    await tx.task.update({
      where: { id: taskId, status: t.status, deletedAt: null, executorId: t.executorId, pausedAt: t.pausedAt },
      data: {
        status: TaskStatus.REVIEW,
        ...(timer ? { actualHours: timer.hours, hoursCapped: timer.capped, pausedAt: null, revertedAt: null, revertedById: null, revertReason: null } : {}),
      },
    });
    const requiredItem = await tx.taskChecklistItem.findFirst({ where: { taskId, isRequired: true, done: false }, select: { title: true } });
    if (requiredItem) throw new ValidationError(`Checklist bắt buộc '${requiredItem.title}' chưa hoàn thành`);
    if (evidenceLink) {
      const item = await tx.taskDeliverable.create({
        data: { ...evidenceLink, taskId, type: "LINK", isFinal: true, createdById: actor.userId },
        select: { id: true },
      });
      ids.push(item.id);
    }
    const deliverables = await tx.taskDeliverable.updateMany({
      where: { id: { in: ids }, taskId, deletedAt: null }, data: { isLocked: true },
    });
    if (deliverables.count !== ids.length) throw new ConflictError("Sản phẩm đã thay đổi. Vui lòng tải lại.");
    const submission = await tx.taskReviewSubmission.create({ data: { taskId, deliverableIds: ids, submissionNote: submissionNote?.trim() || null, submittedById: actor.userId },
      select: { submittedBy: { select: { name: true } }, task: { select: { title: true } } } });
    await audit({ userId: actor.userId, action: "ops.submitTaskForReview", entityType: "Task", entityId: taskId,
      detail: { meta: { title: t.title, customerId: t.customerId, period: t.period, deliverablesCount: ids.length } },
      activity: { note: submissionNote?.trim() || null, deliverableIds: ids },
    }, tx);
    return submission;
  });
  await recomputeParentStatus(t.parentTaskId);
  const approverId = getDesignatedApproverId(t);
  if (approverId && approverId !== actor.userId) {
    const customer = t.customerId ? await prisma.customer.findUnique({ where: { id: t.customerId }, select: { name: true } }) : null;
    await notify(approverId, {
      title: `${submission.submittedBy.name} nộp công việc cần bạn duyệt`,
      body: customer ? `${submission.task.title} — ${customer.name}` : submission.task.title,
      link: `/tasks/${encodeURIComponent(taskId)}`,
      type: "TASK_SUBMITTED_FOR_REVIEW",
    });
  }
}

/** Roll-up deliverables của parent và toàn bộ bước con, dùng cho hồ sơ nghiệm thu cấp kỳ. */
export async function getTaskDeliverablesRollUp(actor: Actor, parentTaskId: string) {
  const parent = await prisma.task.findFirst({ where: { id: parentTaskId, deletedAt: null }, select: { id: true, title: true, managerId: true, assigneeId: true, executorId: true, customerId: true } });
  if (!parent) throw new NotFoundError("Không tìm thấy công việc tổng");
  assertTaskAccess(actor, parent, "read", actor.role === "CEO" ? [] : await getSubordinateUserIds(actor.userId));
  const rows = await prisma.taskDeliverable.findMany({
    where: { deletedAt: null, task: { OR: [{ id: parentTaskId }, { parentTaskId }] } },
    orderBy: { createdAt: "desc" },
    include: { task: { select: { id: true, title: true, parentTaskId: true } }, attachment: { select: { id: true, originalName: true, contentType: true, size: true } } },
  });
  return rows.map((row) => ({ id: row.id, taskId: row.task.id, taskTitle: row.task.title, type: row.type, title: row.title, url: row.url, attachmentId: row.attachment?.id ?? null, originalName: row.attachment?.originalName ?? null, isFinal: row.isFinal, isLocked: row.isLocked, createdAt: row.createdAt.toISOString() }));
}

/**
 * Cập nhật trạng thái công việc từ Kanban board (Dịch vụ thống nhất có RBAC, kiểm tra assignment và lock period)
 */
export async function updateKanbanTaskStatus(actor: Actor, taskId: string, status: string, note?: string) {
  // 1. loadTaskForTimer thực hiện: kiểm tra tồn tại + kiểm tra lock kỳ + kiểm tra quyền phụ trách (assignee/manager/executor/reviewer)
  const t = await loadTaskForTimer(actor, taskId);

  // Chặn đổi thủ công đối với công việc chính (Parent Job)
  if (status === "DELIVERED") throw new ValidationError("Dùng Nộp bàn giao tại Hồ sơ & sản phẩm bàn giao");
  if (status === t.status) return;
  if (t.status === "DELIVERED" || t.status === "SUBMITTED" || (t.status === "REVIEW" && status !== "SUBMITTED") || (t.status === "DONE" && status !== "REVIEW")) {
    throw new ValidationError("Công việc đã hoàn tất hoặc đang duyệt. Vui lòng dùng thao tác Trả về làm lại.");
  }
  const childrenCount = await prisma.task.count({
    where: { parentTaskId: taskId, deletedAt: null },
  });
  if (usesAutomaticTaskStatus(t.type, t.parentTaskId, childrenCount > 0)) {
    throw new ValidationError("Trạng thái công việc này được tổng hợp tự động từ các bước con.");
  }

  if (await gateBlocked(t)) {
    throw new ValidationError("Giai đoạn trước đó chưa hoàn thành cửa khóa (Gate), không thể thay đổi trạng thái công việc này");
  }

  if (status === "TODO") {
    await prisma.$transaction(async (tx) => {
      await tx.task.update({
        where: { id: taskId, status: t.status, deletedAt: null },
        data: {
          status: TaskStatus.TODO,
          startedAt: null,
          completedAt: null,
          pausedAt: null,
          pausedSeconds: 0,
          waitStartedAt: null,
          stuckAt: null,
          stuckLevel: null,
          stuckNote: null,
          waitNote: null,
        },
      });
      await audit({ userId: actor.userId, action: "ops.resetTaskToTodo", entityType: "Task", entityId: taskId, detail: { meta: { title: t.title, customerId: t.customerId, period: t.period, previousStatus: t.status } } }, tx);
    });
    await recomputeParentStatus(t.parentTaskId);
    return;
  }

  if (status === "IN_PROGRESS") {
    if (t.status === "STUCK") {
      await resolveStuck(actor, taskId, note || "Giải quyết vướng mắc qua Kanban");
    } else if (t.status === "WAITING_DOCS") {
      await docsReceived(actor, taskId);
    } else if (t.status === "TODO") {
      await startTask(actor, taskId);
    } else if (t.pausedAt) {
      await resumeTask(actor, taskId);
    } else {
      await prisma.$transaction(async (tx) => {
        await tx.task.update({
          where: { id: taskId, status: t.status, deletedAt: null },
          data: { status: TaskStatus.IN_PROGRESS },
        });
        await audit({ userId: actor.userId, action: "ops.updateTaskStatusInProgress", entityType: "Task", entityId: taskId, detail: { meta: { title: t.title, customerId: t.customerId, period: t.period, previousStatus: t.status } } }, tx);
      });
    }
    await recomputeParentStatus(t.parentTaskId);
    return;
  }

  if (status === "WAITING_DOCS") {
    await waitForDocs(actor, taskId, note || "Chờ tài liệu (Kanban)");
    await recomputeParentStatus(t.parentTaskId);
    return;
  }

  if (status === "STUCK") {
    await markStuck(actor, taskId, note || "Báo vướng mắc qua Kanban");
    await recomputeParentStatus(t.parentTaskId);
    return;
  }

  if (status === "DONE") {
    await completeTask(actor, taskId);
    return;
  }

  if (status === "REVIEW") {
    await submitTaskForReview(actor, taskId, undefined, note);
    return;
  }

  if (status === "SUBMITTED") {
    await approveGateTask(actor, taskId, note);
    return;
  }

  throw new ValidationError("Trạng thái không hợp lệ: " + status);
}

/**
 * Cập nhật thông tin công việc (tiêu đề, hạn chót, kỳ, phân công, ghi chú) có kiểm tra RBAC và lock period.
 * Không thay đổi trạng thái tại đây; chuyển đổi trạng thái phải qua các endpoint nghiệp vụ chuyên biệt.
 */
export async function updateTaskDetail(
  actor: Actor,
  taskId: string,
  data: {
    title?: string;
    period?: string | null;
    dueAt?: string | null;
    customerId?: string | null;
    managerId?: string | null;
    assigneeId?: string | null;
    note?: string | null;
  }
) {
  // 1. Tải công việc và thông tin phân công hiện tại
  const t = await prisma.task.findUnique({
    where: { id: taskId, deletedAt: null },
    select: {
      id: true,
      title: true,
      type: true,
      customerId: true,
      period: true,
      categoryId: true,
      managerId: true,
      assigneeId: true,
      executorId: true,
      customer: { select: { managerId: true, assigneeId: true, executorId: true } },
      parentTask: {
        select: {
          managerId: true,
          assigneeId: true,
          executorId: true,
          customer: { select: { managerId: true, assigneeId: true } },
        },
      },
    },
  });

  if (!t) throw new NotFoundError("Không tìm thấy công việc");

  const subordinates = actor.role === "CEO" ? [] : await getSubordinateUserIds(actor.userId);
  assertTaskAccess(actor, t, "write", subordinates);

  if (data.customerId !== undefined && data.customerId !== t.customerId) {
    throw new ValidationError("Không thể thay đổi khách hàng của công việc đã tạo.");
  }

  const hasAssignmentPower = 
    actor.role === "CEO" || 
    await hasEffectivePermission(actor.userId, "tasks.assign", actor.role) || 
    t.managerId === actor.userId;

  if (!hasAssignmentPower && (data.managerId !== undefined || data.assigneeId !== undefined)) {
    throw new ForbiddenError("Bạn không có quyền thay đổi phân công nhân sự");
  }

  // 4. Cập nhật dữ liệu
  const isSystemJob = t.type === "CATEGORY_JOB" || t.type === "MONTHLY_JOB";
  const updateData: Prisma.TaskUpdateInput = {
    title: isSystemJob ? undefined : (data.title !== undefined ? data.title : undefined),
    period: isSystemJob ? undefined : (data.period !== undefined ? data.period : undefined),
    dueAt: data.dueAt !== undefined ? (data.dueAt ? new Date(data.dueAt) : null) : undefined,
    note: data.note !== undefined ? (data.note || null) : undefined,
  };

  if (hasAssignmentPower) {
    if (data.managerId !== undefined) {
      updateData.manager = data.managerId ? { connect: { id: data.managerId } } : { disconnect: true };
    }
    if (data.assigneeId !== undefined) {
      updateData.assignee = data.assigneeId ? { connect: { id: data.assigneeId } } : { disconnect: true };
    }
  }

  await prisma.task.update({
    where: { id: taskId },
    data: updateData,
  });

  // Đồng bộ người quản lý và người phụ trách xuống toàn bộ các bước con.
  if (hasAssignmentPower) {
    if (data.managerId !== undefined) {
      await prisma.task.updateMany({
        where: { parentTaskId: taskId, deletedAt: null },
        data: { managerId: data.managerId || null },
      });
      // Nếu reviewer cũ của task cha hoặc các bước con chính là người quản lý cũ, tự động cascade reviewer theo manager mới
    }
    if (data.assigneeId !== undefined) {
      await prisma.task.updateMany({
        where: { parentTaskId: taskId, deletedAt: null },
        data: { assigneeId: data.assigneeId || null },
      });
    }

    // Khi chuyển Người quản lý hoặc Chuyên viên phụ trách:
    // Xóa executorId trên chính parent task và các bước con chưa hoàn thành để nhóm cũ mất quyền truy cập hoàn toàn.
    // Nhóm mới sẽ gán lại Người thực hiện.
    if (data.managerId !== undefined || data.assigneeId !== undefined) {
      await prisma.task.update({
        where: { id: taskId },
        data: { executorId: null },
      });
      await prisma.task.updateMany({
        where: {
          parentTaskId: taskId,
          deletedAt: null,
          status: { notIn: ["DONE", "SUBMITTED", "DELIVERED"] },
        },
        data: { executorId: null },
      });
    }
  }

  if (
    hasAssignmentPower &&
    !t.parentTask &&
    data.assigneeId &&
    data.assigneeId !== t.assigneeId &&
    data.assigneeId !== actor.userId
  ) {
    const sender = await prisma.user.findUnique({ where: { id: actor.userId }, select: { name: true } });
    await notify(data.assigneeId, {
      title: `${sender?.name || "Quản lý"} giao: ${data.title ?? t.title}`,
      body: (data.title ?? t.title ?? "").slice(0, 120),
      link: `/work?taskId=${taskId}`,
      type: "TASK_ASSIGNED",
      excludeActorId: actor.userId,
      dedupeKey: `task:${taskId}:assigned:${data.assigneeId}:${Date.now()}`,
    });
  }

  await audit({
    userId: actor.userId,
    action: "ops.updateTaskDetail",
    entityType: "Task",
    entityId: taskId,
  });
}


