import "server-only";
import type { Prisma } from "@prisma/client";
import { contractDate, documentEnd, documentStart } from "@/modules/contract/lifecycle";
import { serviceContractCoverage } from "@/modules/contract/service-coverage";
import { isSopTemplateEnabled, isStageTemplateApplicable, normalizeCycle } from "../sop-schedule";
import { monthWindow } from "./filters";
import type { RadarItem } from "./omission-detector";

type Ownership = { managerId: string | null; assigneeId: string | null; executorId: string | null };

export function serviceDashboardOwner(service: Ownership & { customer: Ownership }) {
  return {
    managerId: service.managerId ?? service.customer.managerId,
    assigneeId: service.assigneeId ?? service.customer.assigneeId,
    executorId: service.executorId ?? service.customer.executorId,
  };
}

export const periodLockKey = (customerId: string, categoryId: string, period: string) => `lock:${customerId}:${categoryId}:${period}`;

export function dashboardServiceScope(ids: string[] | null): Prisma.CustomerServiceWhereInput {
  return ids ? { OR: [
    { managerId: { in: ids } },
    { assigneeId: { in: ids } },
    { managerId: null, customer: { managerId: { in: ids } } },
    { assigneeId: null, customer: { assigneeId: { in: ids } } },
  ] } : {};
}

interface MissingFilters {
  serviceIds?: string[];
  customerId?: string;
  categoryId?: string;
  workerIds?: string[];
  perspective?: "worker" | "supervisor";
  q?: string;
}

export async function findMissingSop(db: Prisma.TransactionClient, ids: string[] | null, period: string, now: Date, filters: MissingFilters = {}) {
  const periodBounds = monthWindow(period);
  const inPeriod = (start: Date | null, end: Date | null) => (!start || contractDate(start) < contractDate(periodBounds.lt)) &&
    (!end || contractDate(end) >= period + "-01");
  const services = (await db.customerService.findMany({
    where: {
      ...dashboardServiceScope(ids),
      id: filters.serviceIds ? { in: filters.serviceIds } : undefined,
      customerId: filters.customerId,
      status: "ACTIVE", active: true,
      customer: { deletedAt: null, serviceStatus: "ACTIVE" },
      serviceCatalog: { active: true, taskCategory: { active: true, id: filters.categoryId } },
    },
    select: {
      id: true, customerId: true, serviceCatalogId: true, billingCycle: true, workFrequency: true,
      startDate: true, endDate: true, managerId: true, assigneeId: true, executorId: true,
      customer: { select: { id: true, name: true, taxPeriod: true, managerId: true, assigneeId: true, executorId: true } },
      serviceCatalog: { select: { name: true, taskCategoryId: true, disabledStageIds: true, disabledTemplateIds: true } },
    },
  })).filter(service => {
    if (normalizeCycle(service.billingCycle) === "one_off" || normalizeCycle(service.workFrequency) === "one_off" ||
      !inPeriod(service.startDate, service.endDate)) return false;
    const owner = serviceDashboardOwner(service);
    const worker = owner.executorId ?? owner.assigneeId;
    const supervisor = worker === owner.assigneeId ? owner.managerId ?? owner.assigneeId : owner.assigneeId ?? owner.managerId;
    const assigned = filters.perspective === "supervisor" ? supervisor : worker;
    if (filters.workerIds && (!assigned || !filters.workerIds.includes(assigned))) return false;
    return !filters.q || (service.customer.name + " " + service.serviceCatalog.name).toLocaleLowerCase("vi").includes(filters.q.toLocaleLowerCase("vi"));
  });
  if (!services.length) return [];
  const customerIds = [...new Set(services.map(service => service.customerId))];
  const categoryIds = [...new Set(services.map(service => service.serviceCatalog.taskCategoryId!))];
  const [existingTasks, contracts, templates, configs, locks] = await Promise.all([
    db.task.findMany({
      where: { period, OR: [
        { customerServiceId: { in: services.map(service => service.id) }, type: "CATEGORY_JOB", parentTaskId: null },
        { customerId: { in: customerIds }, template: { categoryId: { in: categoryIds } } },
      ] },
      select: { customerId: true, customerServiceId: true, templateId: true, type: true, deletedAt: true },
    }),
    db.contract.findMany({ where: { customerId: { in: customerIds }, status: "ACTIVE", deletedAt: null }, include: { items: true } }),
    db.taskTemplate.findMany({
      where: { categoryId: { in: categoryIds }, active: true, stage: { active: true } },
      select: { id: true, categoryId: true, stageId: true, appliesWhen: true, frequencyOverride: true, yearlyMonth: true,
        stage: { select: { frequency: true } } },
    }),
    db.clientTaskConfig.findMany({
      where: { customerId: { in: customerIds }, template: { categoryId: { in: categoryIds } } },
      select: { customerId: true, templateId: true, isEnabled: true, frequency: true },
    }),
    db.systemSetting.findMany({
      where: { key: { in: services.map(service => periodLockKey(service.customerId, service.serviceCatalog.taskCategoryId!, period)) } },
      select: { key: true },
    }),
  ]);
  const jobsByService = new Map(existingTasks.filter(task => task.type === "CATEGORY_JOB").map(job => [job.customerServiceId, job]));
  const occupiedTemplates = new Map(existingTasks.filter(task => task.templateId).map(task => [task.customerId + ":" + task.templateId, task]));
  const deletedChildrenByService = new Set(existingTasks.filter(task => task.deletedAt).map(task => task.customerServiceId));
  const contractsByCustomer = Map.groupBy(contracts, contract => contract.customerId);
  const templatesByCategory = Map.groupBy(templates, template => template.categoryId);
  const configsByTask = new Map(configs.map(config => [config.customerId + ":" + config.templateId, config]));
  const lockSet = new Set(locks.map(lock => lock.key));
  const monthNumber = Number(period.slice(5));
  const covered = new Map<string, Set<string> | null>();
  for (const [customerId, customerContracts] of contractsByCustomer) {
    try {
      const items = serviceContractCoverage(customerContracts, now).items;
      covered.set(customerId, new Set(items.filter(({ contract }) => inPeriod(documentStart(contract), documentEnd(contract)))
        .map(item => item.serviceCatalogId)));
    } catch {
      // A contradictory set of effective addenda requires correction in CRM.
      covered.set(customerId, null);
    }
  }

  const results: RadarItem[] = [];
  for (const service of services) {
    const job = jobsByService.get(service.id);
    if (job && !job.deletedAt) continue;
    const categoryId = service.serviceCatalog.taskCategoryId!;
    const lock = lockSet.has(periodLockKey(service.customerId, categoryId, period));
    const templatesForPeriod = (templatesByCategory.get(categoryId) ?? []).filter(template => {
      const config = configsByTask.get(service.customerId + ":" + template.id);
      return !service.serviceCatalog.disabledStageIds.includes(template.stageId) &&
        !service.serviceCatalog.disabledTemplateIds.includes(template.id) &&
        isSopTemplateEnabled(template.appliesWhen, service.billingCycle, config?.isEnabled) &&
        isStageTemplateApplicable(template, config?.frequency, template.stage.frequency, service.billingCycle, monthNumber, service.customer.taxPeriod);
    });
    if (!templatesForPeriod.length) continue;
    const coverage = covered.get(service.customerId);
    if (coverage !== null && !coverage?.has(service.serviceCatalogId)) continue;
    const occupied = templatesForPeriod.some(template => occupiedTemplates.has(service.customerId + ":" + template.id));
    const blocked = coverage === null ? "Cần rà soát phụ lục hiệu lực." : lock ? "Kỳ đã khóa."
      : job || deletedChildrenByService.has(service.id) ? "Có công việc đã xóa. Kiểm tra hồ sơ trước khi sinh lại."
      : occupied ? "Có bước SOP đã được dùng cho dịch vụ khác trong kỳ. Kiểm tra cấu hình." : null;
    results.push({
      id: "missing:" + service.id, group: "missing", title: service.customer.name + " · " + service.serviceCatalog.name,
      detail: blocked ?? `Kỳ ${period} có bước SOP áp dụng nhưng chưa có job.`,
      customerId: service.customerId, serviceId: blocked ? undefined : service.id, urgent: !blocked,
    });
  }
  return results.sort((a, b) => Number(Boolean(b.urgent)) - Number(Boolean(a.urgent)) || a.title.localeCompare(b.title, "vi"));
}
