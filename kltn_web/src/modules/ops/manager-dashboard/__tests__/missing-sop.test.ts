import type { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { findMissingSop } from "../missing-sop";
import { NOW } from "./fixtures";

vi.mock("server-only", () => ({}));

const effectiveDate = new Date("2026-01-01");
const contract = {
  id: "contract", customerId: "client", docType: "HOP_DONG", parentContractId: null, status: "ACTIVE",
  deletedAt: null, effectiveAt: effectiveDate, serviceStartAt: null, signedAt: effectiveDate,
  expireAt: null, serviceEndAt: null, terminationDate: null, accumulateToParent: false,
  items: [{ serviceCatalogId: "catalog" }],
};
const service = {
  id: "service", customerId: "client", serviceCatalogId: "catalog", billingCycle: "THANG", workFrequency: null,
  startDate: effectiveDate, endDate: null, assigneeId: "worker", managerId: "manager", executorId: null,
  customer: { id: "client", name: "Công ty A", taxPeriod: "THANG", assigneeId: null, managerId: "ceo", executorId: null },
  serviceCatalog: { name: "Dịch vụ thuế", taskCategoryId: "category", disabledStageIds: [] as string[], disabledTemplateIds: [] as string[] },
};
const template = {
  id: "template", categoryId: "category", stageId: "stage", appliesWhen: "always", frequencyOverride: null, yearlyMonth: null,
  stage: { frequency: "THANG" },
};

function database({
  services = [service], tasks = [] as object[], templates = [template], contracts = [contract],
  configs = [] as object[], locks = [] as object[],
} = {}) {
  return {
    customerService: { findMany: vi.fn().mockResolvedValue(services) },
    task: { findMany: vi.fn().mockResolvedValue(tasks) },
    contract: { findMany: vi.fn().mockResolvedValue(contracts) },
    taskTemplate: { findMany: vi.fn().mockResolvedValue(templates) },
    clientTaskConfig: { findMany: vi.fn().mockResolvedValue(configs) },
    systemSetting: { findMany: vi.fn().mockResolvedValue(locks) },
  };
}

describe("eligible SOP generation", () => {
  it("finds an effective recurring service, within scope, that has no job", async () => {
    const db = database();
    expect(await findMissingSop(db as unknown as Prisma.TransactionClient, ["manager"], "2026-11", NOW)).toEqual([
      expect.objectContaining({ group: "missing", customerId: "client", serviceId: "service", urgent: true }),
    ]);
    expect(db.customerService.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ OR: expect.arrayContaining([{ managerId: { in: ["manager"] } }]) }),
    }));
  });

  it("excludes quarter-only, disabled, one-off and uncovered services", async () => {
    const scenarios = [
      database({ templates: [{ ...template, stage: { frequency: "QUY" } }] }),
      database({ services: [{ ...service, serviceCatalog: { ...service.serviceCatalog, disabledStageIds: ["stage"] } }] }),
      database({ services: [{ ...service, billingCycle: "VU_VIEC" }] }),
      database({ contracts: [] }),
      database({ configs: [{ customerId: "client", templateId: "template", isEnabled: false, frequency: null }] }),
      database({ tasks: [{ type: "CATEGORY_JOB", customerServiceId: "service", deletedAt: null }] }),
    ];
    for (const db of scenarios) expect(await findMissingSop(db as unknown as Prisma.TransactionClient, null, "2026-11", NOW)).toEqual([]);
  });

  it("disables generation for locked or deleted jobs and for conflicting SOP templates", async () => {
    const scenarios = [
      database({ locks: [{ key: "lock:client:category:2026-11" }] }),
      database({ tasks: [{ type: "CATEGORY_JOB", customerServiceId: "service", deletedAt: NOW }] }),
      database({ tasks: [{ customerId: "client", customerServiceId: "other-service", templateId: "template", deletedAt: null }] }),
    ];
    for (const db of scenarios) {
      const [finding] = await findMissingSop(db as unknown as Prisma.TransactionClient, null, "2026-11", NOW);
      expect(finding).toBeDefined();
      expect(finding.serviceId).toBeUndefined();
    }
  });
});
