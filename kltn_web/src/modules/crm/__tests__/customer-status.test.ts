import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { prisma } from "@/lib/db";
import { CustomerType, ServiceStatus } from "@prisma/client";
import { setServiceStatus, requiresRecurringTaxProfile } from "../service";
import { customerToday, type CustomerStatusInput } from "../status-schema";
import { writeCustomerStatus } from "../status-history";
import type { Actor } from "@/lib/actor";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/audit", () => ({
  audit: vi.fn(),
}));

function transition(status: ServiceStatus, extra: Partial<CustomerStatusInput> = {}): CustomerStatusInput {
  return { status, effectiveDate: customerToday(), reasonDetail: "Kiểm thử", contractIds: [], attachmentIds: [], ...extra };
}

describe("Customer Status Workflow & Validation Tests (KLTN-CRM-003)", () => {
  let ceoActor: Actor;
  let accountantActor: Actor;
  let unauthorizedActor: Actor;
  let testCustomerId: string;
  let oneOffCustomerId: string;
  let recurringCustomerId: string;

  beforeAll(async () => {
    // Create test users
    const ceo = await prisma.user.create({
      data: {
        id: "test-ceo-user-id",
        email: "ceo-test@example.com",
        name: "Test CEO",
        passwordHash: "dummy-hash",
        role: "CEO",
      },
    });

    const accountant = await prisma.user.create({
      data: {
        id: "test-accountant-user-id",
        email: "acc-test@example.com",
        name: "Test Accountant",
        passwordHash: "dummy-hash",
        role: "ACCOUNTANT",
      },
    });

    const unauthorized = await prisma.user.create({
      data: {
        id: "test-unauth-user-id",
        email: "unauth-test@example.com",
        name: "Test Unauthorized",
        passwordHash: "dummy-hash",
        role: "SALES",
      },
    });

    ceoActor = { userId: ceo.id, role: ceo.role, roles: [ceo.role] };
    accountantActor = { userId: accountant.id, role: accountant.role, roles: [accountant.role] };
    unauthorizedActor = { userId: unauthorized.id, role: unauthorized.role, roles: [unauthorized.role] };

    // Create a test customer in LEAD status
    const customer = await prisma.customer.create({
      data: {
        name: "Công ty Kiểm thử KLTN-CRM-003",
        customerType: CustomerType.DOANH_NGHIEP,
        fileCode: "TEST-CRM-003",
        serviceStatus: ServiceStatus.LEAD,
        assigneeId: accountant.id,
      },
    });
    testCustomerId = customer.id;
  });

  afterAll(async () => {
    // Cleanup
    const customerIds = [testCustomerId, oneOffCustomerId, recurringCustomerId].filter(Boolean);
    await prisma.customerService.deleteMany({ where: { customerId: { in: customerIds } } });
    await prisma.contract.deleteMany({ where: { customerId: { in: customerIds } } });
    await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
    await prisma.user.deleteMany({
      where: { id: { in: [ceoActor.userId, accountantActor.userId, unauthorizedActor.userId] } },
    });
  });

  it("1. Assignee can transition customer from LEAD to REVIEWING", async () => {
    await setServiceStatus(accountantActor, testCustomerId, transition(ServiceStatus.REVIEWING));
    const updated = await prisma.customer.findUnique({ where: { id: testCustomerId } });
    expect(updated?.serviceStatus).toBe(ServiceStatus.REVIEWING);
  });

  it("2. Transition from REVIEWING to ACTIVE is rejected when missing required tax and contract info", async () => {
    await expect(
      setServiceStatus(ceoActor, testCustomerId, transition(ServiceStatus.ACTIVE))
    ).rejects.toThrow(/thiếu thông tin bắt buộc/i);
  });

  it("3. Transition from REVIEWING to ACTIVE succeeds when all required fields and contracts are present", async () => {
    // Update customer with complete tax profile
    await prisma.customer.update({
      where: { id: testCustomerId },
      data: {
        taxCode: "0102030405",
        taxAgent: "Chi cục Thuế Quận 1",
        vatMethod: "KHAU_TRU",
        taxPeriod: "THANG",
        serviceStartAt: new Date("2026-09-01"),
        serviceStartDate: new Date("2026-09-01"),
        firstTaxPeriod: "Tháng 09/2026",
      },
    });

    // Create a contract
    await prisma.contract.create({
      data: {
        customerId: testCustomerId,
        contractCode: "HD-TEST-CRM-003",
        status: "ACTIVE",
        effectiveAt: new Date("2026-09-01"),
        expireAt: new Date("2027-09-01"),
      },
    });

    // Now transition to ACTIVE should succeed
    await setServiceStatus(ceoActor, testCustomerId, transition(ServiceStatus.ACTIVE));
    const updated = await prisma.customer.findUnique({ where: { id: testCustomerId } });
    expect(updated?.serviceStatus).toBe(ServiceStatus.ACTIVE);
  });

  it.each([ServiceStatus.LEAD, ServiceStatus.REVIEWING])("rejects ACTIVE -> %s even for CEO without changing contracts, customer or history", async (status) => {
    const before = await prisma.customer.findUniqueOrThrow({ where: { id: testCustomerId } });
    const contractsBefore = await prisma.contract.findMany({ where: { customerId: testCustomerId }, orderBy: { id: "asc" } });
    const historyBefore = await prisma.customerStatusHistory.findMany({ where: { customerId: testCustomerId }, orderBy: { id: "asc" } });
    const auditsBefore = await prisma.auditLog.count({ where: { entityId: testCustomerId, action: "customer.status" } });
    expect(before.serviceStatus).toBe(ServiceStatus.ACTIVE);

    await expect(setServiceStatus(ceoActor, testCustomerId, transition(status))).rejects.toThrow("Khách hàng đang hoạt động không thể chuyển về");
    await expect(prisma.$transaction((tx) => writeCustomerStatus(tx, before, status, ceoActor.userId, {
      effectiveDate: new Date(), reasonDetail: "Direct status write regression",
    }))).rejects.toThrow("Khách hàng đang hoạt động không thể chuyển về");

    expect(await prisma.customer.findUniqueOrThrow({ where: { id: testCustomerId } })).toEqual(before);
    expect(await prisma.contract.findMany({ where: { customerId: testCustomerId }, orderBy: { id: "asc" } })).toEqual(contractsBefore);
    expect(await prisma.customerStatusHistory.findMany({ where: { customerId: testCustomerId }, orderBy: { id: "asc" } })).toEqual(historyBefore);
    expect(await prisma.auditLog.count({ where: { entityId: testCustomerId, action: "customer.status" } })).toBe(auditsBefore);
  });

  it("4. Assigned editor can pause service and CEO can end service with contract termination", async () => {
    const pause = transition(ServiceStatus.PAUSED, {
      reasonCategory: "Kiểm thử", pausedUntil: "2099-01-01", pauseReminderAt: customerToday(),
    });
    await setServiceStatus(accountantActor, testCustomerId, pause);
    let updated = await prisma.customer.findUnique({ where: { id: testCustomerId } });
    expect(updated?.serviceStatus).toBe(ServiceStatus.PAUSED);

    const contracts = await prisma.contract.findMany({ where: { customerId: testCustomerId, status: "ACTIVE" } });
    await setServiceStatus(ceoActor, testCustomerId, transition(ServiceStatus.CHURNED, {
      reasonCategory: "Kiểm thử", handoverChecklist: { token: "NA", access: "PENDING", records: "DONE", debt: "PENDING" },
      contractIds: contracts.map((contract) => contract.id), contractReason: "Kiểm thử thanh lý",
    }));
    expect(await prisma.customerStatusHistory.count({ where: { customerId: testCustomerId, toStatus: "CHURNED" } })).toBe(1);
    expect(await prisma.contract.count({ where: { customerId: testCustomerId, status: "ACTIVE" } })).toBe(0);
    updated = await prisma.customer.findUnique({ where: { id: testCustomerId } });
    expect(updated?.serviceStatus).toBe(ServiceStatus.CHURNED);
  });

  it("5. Helper requiresRecurringTaxProfile correctly classifies services", () => {
    // Empty services -> false
    expect(requiresRecurringTaxProfile([])).toBe(false);

    // One-off service (KT-GIAITRINH) -> false
    expect(
      requiresRecurringTaxProfile([
        {
          billingCycle: "VU_VIEC",
          serviceCatalog: {
            serviceType: "ONE_OFF",
            taxPeriodType: "NONE",
            category: "KE_TOAN_THUE",
          },
        },
      ])
    ).toBe(false);

    // Recurring service (KT-DINH-KY-QUY) -> true
    expect(
      requiresRecurringTaxProfile([
        {
          billingCycle: "QUY",
          serviceCatalog: {
            serviceType: "RECURRING",
            taxPeriodType: "QUARTERLY",
            category: "KE_TOAN_THUE",
          },
        },
      ])
    ).toBe(true);

    // Mixed services (one-off + recurring) -> true
    expect(
      requiresRecurringTaxProfile([
        {
          billingCycle: "VU_VIEC",
          serviceCatalog: { serviceType: "ONE_OFF", taxPeriodType: "NONE", category: "KE_TOAN_THUE" },
        },
        {
          billingCycle: "THANG",
          serviceCatalog: { serviceType: "RECURRING", taxPeriodType: "MONTHLY", category: "KE_TOAN_THUE" },
        },
      ])
    ).toBe(true);
  });

  it("6. Customer with only ONE-OFF service (e.g. KT-GIAITRINH) can transition to ACTIVE without taxPeriod / firstTaxPeriod", async () => {
    const oneOffCatalog = await prisma.serviceCatalog.findFirst({
      where: { code: "KT-GIAITRINH" },
    });

    const cOneOff = await prisma.customer.create({
      data: {
        name: "Công ty Vụ việc Giải trình Thuế",
        customerType: CustomerType.DOANH_NGHIEP,
        fileCode: "TEST-CRM-ONEOFF",
        taxCode: "0319876543",
        taxAgent: "Chi cục Thuế Quận Tân Bình",
        serviceStartAt: new Date("2026-09-01"),
        serviceStatus: ServiceStatus.REVIEWING,
        // Lưu ý: taxPeriod, firstTaxPeriod, vatMethod đều null
      },
    });
    oneOffCustomerId = cOneOff.id;

    if (oneOffCatalog) {
      await prisma.customerService.create({
        data: {
          customerId: oneOffCustomerId,
          serviceCatalogId: oneOffCatalog.id,
          billingCycle: "VU_VIEC",
          active: false,
          status: "PENDING",
        },
      });
    }

    // Chuyển sang ACTIVE -> Thành công, không bị lỗi thiếu Kỳ kê khai thuế
    await setServiceStatus(ceoActor, oneOffCustomerId, transition(ServiceStatus.ACTIVE));
    const updated = await prisma.customer.findUnique({ where: { id: oneOffCustomerId } });
    expect(updated?.serviceStatus).toBe(ServiceStatus.ACTIVE);
  });

  it("7. Customer with RECURRING service is rejected when taxPeriod or firstTaxPeriod is missing", async () => {
    const recurringCatalog = await prisma.serviceCatalog.findFirst({
      where: { code: "KT-DINH-KY-QUY" },
    });

    const cRec = await prisma.customer.create({
      data: {
        name: "Công ty Dịch vụ Kế toán Định kỳ Quý",
        customerType: CustomerType.DOANH_NGHIEP,
        fileCode: "TEST-CRM-REC",
        taxCode: "0319876544",
        taxAgent: "Chi cục Thuế Quận 3",
        serviceStartAt: new Date("2026-09-01"),
        serviceStatus: ServiceStatus.REVIEWING,
        // Thiếu taxPeriod, firstTaxPeriod
      },
    });
    recurringCustomerId = cRec.id;

    if (recurringCatalog) {
      await prisma.customerService.create({
        data: {
          customerId: recurringCustomerId,
          serviceCatalogId: recurringCatalog.id,
          billingCycle: "QUY",
          active: false,
          status: "PENDING",
        },
      });
    }

    // Chuyển sang ACTIVE -> Bị từ chối vì thiếu Kỳ kê khai thuế và Kỳ đầu tiên
    await expect(
      setServiceStatus(ceoActor, recurringCustomerId, transition(ServiceStatus.ACTIVE))
    ).rejects.toThrow(/Kỳ kê khai thuế/i);
  });

  it("8. Customer with a complete recurring schedule can activate without tax agent or VAT method", async () => {
    await prisma.customer.update({
      where: { id: recurringCustomerId },
      data: {
        taxPeriod: "QUY",
        firstTaxPeriod: "Q4/2026",
        taxAgent: null,
        vatMethod: null,
      },
    });

    await setServiceStatus(ceoActor, recurringCustomerId, transition(ServiceStatus.ACTIVE));
    const updated = await prisma.customer.findUnique({ where: { id: recurringCustomerId } });
    expect(updated?.serviceStatus).toBe(ServiceStatus.ACTIVE);
  });
});
