import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/lib/actor";
import { prisma } from "@/lib/db";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/push", () => ({ notify: vi.fn().mockResolvedValue(undefined) }));
import { activateCustomerAndServices, getCustomerServicesWithContracts, updateCustomerServiceStatus } from "../service";
import { generateJobForCustomer } from "@/modules/ops/service";
import { reconcileDueContractServices, setContractStatus, terminateContract, type ServiceActionOnContractTermination } from "@/modules/contract/service";
import { contractDate } from "@/modules/contract/lifecycle";
import { loadServiceContractCoverage, UNCOVERED_SERVICE_REASON } from "@/modules/contract/service-coverage";

describe("contract prerequisite for customer service operations", () => {
  const key = randomUUID();
  const actor: Actor = { userId: `service-coverage-${key}`, role: "CEO", roles: ["CEO"] };
  let customerId: string;
  let catalogId: string;
  let otherCatalogId: string;
  let categoryId: string;
  let serviceId: string;
  let contractIds: string[];
  let otherCustomerId: string;
  const now = new Date();
  const today = contractDate(now);
  const period = today.slice(0, 7);
  const start = new Date("2020-01-01");
  const end = new Date("2099-12-31");

  beforeAll(async () => {
    await prisma.user.create({ data: { id: actor.userId, name: "Service coverage QA", email: `${key}@example.com`, passwordHash: "test", role: "CEO" } });
    const category = await prisma.taskCategory.create({ data: { code: `SC-${key}`, name: "Coverage QA" } });
    categoryId = category.id;
    const stage = await prisma.taskStage.create({ data: { categoryId, name: "Work", order: 1 } });
    await prisma.taskTemplate.create({ data: { categoryId, stageId: stage.id, code: `SC-${key}`, name: "Work", groupCode: "AC", isRequiredDefault: true } });
    catalogId = (await prisma.serviceCatalog.create({ data: { code: `SC-${key}`, name: "Dịch vụ kiểm thử", category: "QA", taskCategoryId: categoryId } })).id;
    otherCatalogId = (await prisma.serviceCatalog.create({ data: { code: `SCO-${key}`, name: "Dịch vụ khác", category: "QA" } })).id;
  });
  beforeEach(async () => {
    contractIds = [];
    customerId = (await prisma.customer.create({ data: { name: "Coverage fixture", serviceStatus: "ACTIVE" } })).id;
    otherCustomerId = (await prisma.customer.create({ data: { name: "Other coverage fixture", serviceStatus: "ACTIVE" } })).id;
    serviceId = (await prisma.customerService.create({ data: { customerId, serviceCatalogId: catalogId, status: "PENDING", active: false, billingCycle: "THANG" } })).id;
  });
  afterEach(async () => {
    await prisma.auditLog.deleteMany({ where: { OR: [{ userId: actor.userId }, { entityId: { in: [customerId, serviceId, ...contractIds] } }] } });
    await prisma.taskChecklistItem.deleteMany({ where: { task: { customerId } } });
    await prisma.task.deleteMany({ where: { customerId } });
    await prisma.contract.deleteMany({ where: { customerId: { in: [customerId, otherCustomerId] } } });
    await prisma.customerService.deleteMany({ where: { customerId } });
    await prisma.customerStatusHistory.deleteMany({ where: { customerId } });
    await prisma.customer.deleteMany({ where: { id: { in: [customerId, otherCustomerId] } } });
  });
  afterAll(async () => {
    await prisma.taskTemplate.deleteMany({ where: { categoryId } });
    await prisma.taskStage.deleteMany({ where: { categoryId } });
    await prisma.serviceCatalog.deleteMany({ where: { id: { in: [catalogId, otherCatalogId] } } });
    await prisma.taskCategory.deleteMany({ where: { id: categoryId } });
    await prisma.user.deleteMany({ where: { id: actor.userId } });
  });

  async function contract(options: { status?: string; customerId?: string; catalogId?: string; from?: Date; until?: Date; parentContractId?: string; docType?: string } = {}) {
    const doc = await prisma.contract.create({ data: {
      customerId: options.customerId ?? customerId, status: options.status ?? "ACTIVE", docType: options.docType ?? "HOP_DONG",
      parentContractId: options.parentContractId, effectiveAt: options.from ?? start, serviceStartAt: options.from ?? start,
      expireAt: options.until ?? end, serviceEndAt: options.until ?? end, billingCycle: "THANG",
      items: { create: { order: 1, serviceCatalogId: options.catalogId ?? catalogId, name: "Coverage", unit: "Tháng", unitPrice: 100n, amount: 100n } },
    } });
    contractIds.push(doc.id);
    return doc;
  }

  it.each([
    { status: "DRAFT" }, { status: "EXPIRED" }, { status: "TERMINATED" },
    { from: new Date("2099-01-01") }, { until: new Date("2020-01-01") },
  ])("rejects inactive or out-of-term contracts: %j", async (options) => {
    await contract(options);
    await expect(updateCustomerServiceStatus(actor, serviceId, "ACTIVE")).rejects.toThrow("hợp đồng/phụ lục");
    await expect(activateCustomerAndServices(actor, customerId, [serviceId])).rejects.toThrow("hợp đồng/phụ lục");
    expect(await prisma.customerService.findUniqueOrThrow({ where: { id: serviceId } })).toMatchObject({ status: "PENDING", active: false });
  });

  it("rejects no contract, another customer's contract, and unrelated services even for CEO", async () => {
    await expect(updateCustomerServiceStatus(actor, serviceId, "ACTIVE")).rejects.toThrow("hợp đồng/phụ lục");
    await contract({ customerId: otherCustomerId });
    await contract({ catalogId: otherCatalogId });
    await expect(updateCustomerServiceStatus(actor, serviceId, "ACTIVE")).rejects.toThrow("hợp đồng/phụ lục");
    const [row] = await getCustomerServicesWithContracts(actor, customerId);
    expect(row.activationBlockedReason).toBeTruthy();
  });

  it("rejects contracts with no known start date and rechecks service state instead of trusting a supplied snapshot", async () => {
    const doc = await contract();
    await prisma.contract.update({ where: { id: doc.id }, data: { effectiveAt: null, serviceStartAt: null, signedAt: null } });
    await expect(updateCustomerServiceStatus(actor, serviceId, "ACTIVE")).rejects.toThrow("hợp đồng/phụ lục");
    await expect(generateJobForCustomer({ id: serviceId, customerId, billingCycle: "THANG", serviceCatalog: { taskCategoryId: categoryId } }, period, actor))
      .rejects.toThrow("chưa ở trạng thái");
  });

  it("does not activate services by approving a contract whose supply term has already ended", async () => {
    const doc = await contract({ status: "DRAFT", from: new Date("2019-01-01"), until: new Date("2020-01-01") });
    await expect(setContractStatus(actor, doc.id, "ACTIVE")).rejects.toThrow("hết thời hạn cung ứng");
    expect((await prisma.customerService.findUniqueOrThrow({ where: { id: serviceId } })).status).toBe("PENDING");
  });

  it("does not extend an expired contract just because its completion deadline is later", async () => {
    const doc = await contract({ status: "DRAFT", from: new Date("2019-01-01"), until: new Date("2020-01-01") });
    await prisma.contract.update({ where: { id: doc.id }, data: { serviceEndAt: end } });
    await expect(setContractStatus(actor, doc.id, "ACTIVE")).rejects.toThrow("hết thời hạn cung ứng");
    expect((await prisma.contract.findUniqueOrThrow({ where: { id: doc.id } })).status).toBe("DRAFT");
    expect((await prisma.customerService.findUniqueOrThrow({ where: { id: serviceId } })).status).toBe("PENDING");
  });

  it("activates, links, and generates idempotently under a valid contract", async () => {
    const doc = await contract();
    await updateCustomerServiceStatus(actor, serviceId, "ACTIVE");
    expect(await prisma.customerServiceContractLink.count({ where: { customerServiceId: serviceId, contractId: doc.id, status: "ACTIVE" } })).toBe(1);
    expect((await getCustomerServicesWithContracts(actor, customerId))[0].activationBlockedReason).toBeNull();
    expect(await generateJobForCustomer(serviceId, period, actor)).toBe(1);
    expect(await generateJobForCustomer(serviceId, period, actor)).toBe(0);
  });

  it("rolls back the entire bulk operation when any selected service lacks coverage", async () => {
    await contract();
    const missing = await prisma.customerService.create({ data: { customerId, serviceCatalogId: otherCatalogId, status: "PENDING", active: false } });
    await prisma.customer.update({ where: { id: customerId }, data: { serviceStatus: "REVIEWING" } });
    await expect(activateCustomerAndServices(actor, customerId, [serviceId, missing.id])).rejects.toThrow("hợp đồng/phụ lục");
    expect(await prisma.customerService.count({ where: { customerId, status: "ACTIVE" } })).toBe(0);
    expect(await prisma.customerServiceContractLink.count({ where: { customerServiceId: serviceId } })).toBe(0);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: customerId } })).serviceStatus).toBe("REVIEWING");
  });

  it("bulk activation accepts only services belonging to this customer and covered by its contract", async () => {
    await contract();
    const foreign = await prisma.customerService.create({ data: { customerId: otherCustomerId, serviceCatalogId: catalogId, status: "PENDING", active: false } });
    await expect(activateCustomerAndServices(actor, customerId, [serviceId, foreign.id])).rejects.toThrow("đúng khách hàng");
    await activateCustomerAndServices(actor, customerId, [serviceId]);
    expect((await prisma.customerService.findUniqueOrThrow({ where: { id: serviceId } })).status).toBe("ACTIVE");
  });

  it("uses inclusive Vietnam business dates and rejects an activation date outside coverage", async () => {
    await contract({ from: new Date(`${today}T00:00:00+07:00`), until: new Date(`${today}T00:00:00+07:00`) });
    expect((await loadServiceContractCoverage(prisma, customerId, new Date(`${today}T23:59:59+07:00`))).catalogIds.has(catalogId)).toBe(true);
    await expect(updateCustomerServiceStatus(actor, serviceId, "ACTIVE", undefined, "2019-01-01")).rejects.toThrow("hợp đồng/phụ lục");
    await expect(updateCustomerServiceStatus(actor, serviceId, "ACTIVE", undefined, "2099-01-01")).rejects.toThrow("Chưa đến ngày");
    await updateCustomerServiceStatus(actor, serviceId, "ACTIVE");
  });

  it("keeps the service running when another effective contract still covers it after termination", async () => {
    const doc = await contract();
    await contract();
    await updateCustomerServiceStatus(actor, serviceId, "ACTIVE");
    await terminateContract(actor, doc.id, false, []);
    expect((await prisma.customerService.findUniqueOrThrow({ where: { id: serviceId } })).status).toBe("ACTIVE");
  });

  it("applies a replacement addendum while preserving independent contract coverage", async () => {
    const base = await contract();
    await contract({ docType: "PHU_LUC", parentContractId: base.id, catalogId: otherCatalogId, from: new Date("2021-01-01") });
    await expect(updateCustomerServiceStatus(actor, serviceId, "ACTIVE")).rejects.toThrow("hợp đồng/phụ lục");
    await contract();
    await updateCustomerServiceStatus(actor, serviceId, "ACTIVE");
    expect((await loadServiceContractCoverage(prisma, customerId)).catalogIds.has(catalogId)).toBe(true);
  });

  it("blocks legacy ACTIVE data and repairs it without deleting existing tasks", async () => {
    await prisma.customerService.update({ where: { id: serviceId }, data: { status: "ACTIVE", active: true, statusReason: "Giữ dịch vụ đến rà soát 2099-01-01: legacy" } });
    const task = await prisma.task.create({ data: { customerId, customerServiceId: serviceId, title: "Historical work", status: "DONE" } });
    await expect(generateJobForCustomer(serviceId, period, actor)).rejects.toThrow("hợp đồng/phụ lục");
    await reconcileDueContractServices(now, customerId);
    expect(await prisma.customerService.findUniqueOrThrow({ where: { id: serviceId } })).toMatchObject({ status: "PAUSED", active: false, statusReason: UNCOVERED_SERVICE_REASON });
    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe("DONE");
  });

  it("expires coverage, pauses the service, and resumes only after a valid replacement exists", async () => {
    const doc = await contract();
    await updateCustomerServiceStatus(actor, serviceId, "ACTIVE");
    await prisma.contract.update({ where: { id: doc.id }, data: { expireAt: new Date("2020-01-01") } });
    await reconcileDueContractServices(now, customerId);
    expect((await prisma.customerService.findUniqueOrThrow({ where: { id: serviceId } })).status).toBe("PAUSED");
    await contract();
    await reconcileDueContractServices(now, customerId);
    expect((await prisma.customerService.findUniqueOrThrow({ where: { id: serviceId } })).status).toBe("ACTIVE");
  });

  it("rejects the old KEEP bypass and serializes activation against termination", async () => {
    const doc = await contract();
    await updateCustomerServiceStatus(actor, serviceId, "ACTIVE");
    await expect(terminateContract(actor, doc.id, false,
      [{ customerServiceId: serviceId, action: "KEEP" }] as unknown as ServiceActionOnContractTermination[])).rejects.toThrow("tạm dừng hoặc kết thúc");
    expect((await prisma.contract.findUniqueOrThrow({ where: { id: doc.id } })).status).toBe("ACTIVE");
    const results = await Promise.allSettled([
      updateCustomerServiceStatus(actor, serviceId, "ACTIVE"),
      terminateContract(actor, doc.id, false, [{ customerServiceId: serviceId, action: "PAUSE" }]),
    ]);
    expect(results[1].status).toBe("fulfilled");
    expect(await prisma.customerService.findUniqueOrThrow({ where: { id: serviceId } })).toMatchObject({ status: "PAUSED", active: false });
    await expect(updateCustomerServiceStatus(actor, serviceId, "ACTIVE")).rejects.toThrow("hợp đồng/phụ lục");
  });
});
