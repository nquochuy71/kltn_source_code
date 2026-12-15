import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { prisma } from "@/lib/db";
import { CustomerType, Role } from "@prisma/client";
import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/push", () => ({ notify: vi.fn().mockResolvedValue(undefined) }));

import { saveContract, setContractStatus, getContract } from "../service";
import { saveCustomer } from "@/modules/crm/service";
import type { Actor } from "@/lib/actor";
import { contractSchema } from "../schema";
import { ValidationError } from "@/lib/errors";

describe("Contract Customer Type Synchronization Tests", () => {
  let mockActor: Actor;
  const createdCustomerIds: string[] = [];
  const createdContractIds: string[] = [];

  beforeAll(async () => {
    mockActor = {
      userId: `contract-type-${randomUUID()}`,
      role: Role.CEO,
      roles: [Role.CEO],
    };

    // Ensure test user exists in DB to prevent foreign key errors if audited
    await prisma.user.upsert({
      where: { id: mockActor.userId },
      update: { role: Role.CEO },
      create: {
        id: mockActor.userId,
        email: `${mockActor.userId}@example.com`,
        name: "Test Actor",
        passwordHash: "dummy",
        role: Role.CEO,
      },
    });
  });

  afterAll(async () => {
    // Cleanup
    await prisma.contractServiceItem.deleteMany({ where: { contract: { customerId: { in: createdCustomerIds } } } });
    await prisma.contract.deleteMany({ where: { customerId: { in: createdCustomerIds } } });
    await prisma.customerOnboardingDocument.deleteMany({ where: { customerId: { in: createdCustomerIds } } });
    await prisma.customer.deleteMany({ where: { id: { in: createdCustomerIds } } });
    await prisma.auditLog.deleteMany({ where: { userId: mockActor.userId } });
    await prisma.user.delete({ where: { id: mockActor.userId } });
  });

  async function createTestCustomer(type: CustomerType, name = "Test Company") {
    const cust = await prisma.customer.create({
      data: {
        customerType: type,
        name,
        fileCode: `TC${Math.floor(1000 + Math.random() * 9000)}`,
        taxCode: "0109876543",
        serviceStatus: "LEAD",
      },
    });
    createdCustomerIds.push(cust.id);
    return cust;
  }

  it("rejects contradictory dates before changing a draft or its service items", async () => {
    const cust = await createTestCustomer(CustomerType.DOANH_NGHIEP);
    const input = contractSchema.parse({ customerId: cust.id, customerRep: "Representative", signedAt: "2026-11-24",
      effectiveAt: "2026-11-24", serviceStartAt: "2026-11-01",
      expireAt: "2028-11-30", serviceEndAt: "2028-11-30",
      items: [{ name: "Date validation fixture", unitPrice: "1500000" }],
    });
    const original = await saveContract(mockActor, input);
    createdContractIds.push(original.id);
    const before = await prisma.contract.findUniqueOrThrow({ where: { id: original.id }, include: { items: true } });
    const logsBefore = await prisma.auditLog.count({ where: { entityId: original.id } });
    // Direct service calls must enforce the same rule even if a caller bypasses Zod.
    await expect(saveContract(mockActor, { ...input, id: original.id,
      serviceEndAt: new Date("2026-11-23"), note: "Must not be saved", items: [],
    })).rejects.toMatchObject({ fieldErrors: { serviceEndAt: expect.stringContaining("24/11/2026") } });
    expect(await prisma.contract.findUniqueOrThrow({ where: { id: original.id }, include: { items: true } })).toEqual(before);
    expect(await prisma.auditLog.count({ where: { entityId: original.id } })).toBe(logsBefore);

    await expect(saveContract(mockActor, { ...input, id: null, serviceEndAt: new Date("2026-11-23") }))
      .rejects.toBeInstanceOf(ValidationError);
    expect(await prisma.contract.count({ where: { customerId: cust.id } })).toBe(1);
  });

  it.each(["DINH_KY", "VU_VIEC"] as const)("saves and activates %s drafts with completion on either side of expiry", async (contractType) => {
    const cust = await createTestCustomer(CustomerType.DOANH_NGHIEP);
    for (const serviceEndAt of ["2098-11-30", "2100-11-30"]) {
      const input = contractSchema.parse({ customerId: cust.id, contractType, customerRep: "Representative", signedAt: "2020-01-01",
        effectiveAt: "2020-01-01", serviceStartAt: contractType === "DINH_KY" ? "2020-01-01" : "",
        expireAt: "2099-11-30", serviceEndAt,
        items: [{ name: "Date policy fixture", unit: contractType === "DINH_KY" ? "Tháng" : "Lần", unitPrice: "1500000" }],
      });
      const saved = await saveContract(mockActor, input);
      createdContractIds.push(saved.id);
      expect(saved.serviceEndAt?.toISOString().slice(0, 10)).toBe(serviceEndAt);
      await setContractStatus(mockActor, saved.id, "ACTIVE");
      expect((await prisma.contract.findUniqueOrThrow({ where: { id: saved.id } })).status).toBe("ACTIVE");
    }
  });

  it("should normalize templateKind to company for any customer type", async () => {
    const cust = await createTestCustomer(CustomerType.DOANH_NGHIEP);

    const contract = await saveContract(mockActor, {
      id: null,
      customerId: cust.id,
      docType: "HOP_DONG",
      contractType: "DINH_KY",
      templateKind: "hkd", // Truyền hkd nhưng hệ thống tự động chuẩn hóa về company
      contractCode: "DHP-TEST-MISMATCH/2026/001",
      abbr: "TEST",
      vatPercent: 8,
      signedAt: new Date("2026-08-01"),
      effectiveAt: new Date("2026-08-01"),
      expireAt: new Date("2027-07-31"),
      serviceStartAt: new Date("2026-08-01"),
      serviceEndAt: new Date("2027-07-31"),
      employeeRange: null,
      customerRep: "Representative",
      customerRepGender: "Ông",
      customerRepTitle: "Giám đốc",
      partyAPhone: null,
      dhpEntity: "ke-toan",
      items: [{ name: "Dịch vụ kế toán", unit: "Tháng", period: "1", unitPrice: 2000000n }],
      note: null,
      parentContractId: null,
      refContractNo: null,
      refContractDate: null,
      addendumContent: null,
      accumulateToParent: false,
    });

    expect(contract.templateKind).toBe("company");
  });


  it("should successfully save a contract with matched templateKind", async () => {
    const cust = await createTestCustomer(CustomerType.DOANH_NGHIEP);

    const contract = await saveContract(mockActor, {
      id: null,
      customerId: cust.id,
      docType: "HOP_DONG",
      contractType: "DINH_KY",
      templateKind: "company", // Matched!
      contractCode: "DHP-TEST-MATCH/2026/002",
      abbr: "TEST",
      vatPercent: 8,
      signedAt: new Date("2026-08-01"),
      effectiveAt: new Date("2026-08-01"),
      expireAt: new Date("2027-07-31"),
      serviceStartAt: new Date("2026-08-01"),
      serviceEndAt: new Date("2027-07-31"),
      employeeRange: null,
      customerRep: "Representative",
      customerRepGender: "Ông",
      customerRepTitle: "Giám đốc",
      partyAPhone: null,
      dhpEntity: "ke-toan",
      items: [{ name: "Dịch vụ kế toán", unit: "Tháng", period: "1", unitPrice: 2000000n }],
      note: null,
      parentContractId: null,
      refContractNo: null,
      refContractDate: null,
      addendumContent: null,
      accumulateToParent: false,
    });

    expect(contract).toBeDefined();
    expect(contract.id).toBeDefined();
    createdContractIds.push(contract.id);
  });

  it("should create a customer snapshot on transition to ACTIVE and override customer details on getContract", async () => {
    const cust = await createTestCustomer(CustomerType.HO_KINH_DOANH, "Hộ kinh doanh Hoa Lan");

    const contract = await saveContract(mockActor, {
      id: null,
      customerId: cust.id,
      docType: "HOP_DONG",
      contractType: "DINH_KY",
      templateKind: "hkd", // Matched Hộ kinh doanh!
      contractCode: "DHP-TEST-SNAP/2026/003",
      abbr: "TEST",
      vatPercent: 8,
      signedAt: new Date("2026-08-01"),
      effectiveAt: new Date("2026-08-01"),
      expireAt: new Date("2027-07-31"),
      serviceStartAt: new Date("2026-08-01"),
      serviceEndAt: new Date("2027-07-31"),
      employeeRange: null,
      customerRep: "Lê Văn Lan",
      customerRepGender: "Ông",
      customerRepTitle: "Chủ hộ",
      partyAPhone: null,
      dhpEntity: "ke-toan",
      items: [{ name: "Dịch vụ kế toán", unit: "Tháng", period: "1", unitPrice: 2000000n }],
      note: null,
      parentContractId: null,
      refContractNo: null,
      refContractDate: null,
      addendumContent: null,
      accumulateToParent: false,
    });
    createdContractIds.push(contract.id);

    // 1. Transition contract to ACTIVE -> trigger snapshotting
    await setContractStatus(mockActor, contract.id, "ACTIVE");

    // 2. Modify customer details in DB
    await prisma.customer.update({
      where: { id: cust.id },
      data: {
        name: "Hộ kinh doanh Hoa Lan (ĐÃ ĐỔI TÊN)",
        taxCode: "9999999999",
      },
    });

    // 3. Fetch contract details and confirm it uses snapshotted details
    const fetchedContract = await getContract(mockActor, contract.id);
    expect(fetchedContract.customer.name).toBe("Hộ kinh doanh Hoa Lan");
    expect(fetchedContract.customer.taxCode).toBe("0109876543");
  });

  it("should prevent customerType modification in CRM if customer has active contracts", async () => {
    const cust = await createTestCustomer(CustomerType.DOANH_NGHIEP, "Công ty Đang Hoạt Động");

    const contract = await saveContract(mockActor, {
      id: null,
      customerId: cust.id,
      docType: "HOP_DONG",
      contractType: "DINH_KY",
      templateKind: "company",
      contractCode: "DHP-TEST-CRM-LOCK/2026/004",
      abbr: "TEST",
      vatPercent: 8,
      signedAt: new Date("2026-08-01"),
      effectiveAt: new Date("2026-08-01"),
      expireAt: new Date("2027-07-31"),
      serviceStartAt: new Date("2026-08-01"),
      serviceEndAt: new Date("2027-07-31"),
      employeeRange: null,
      customerRep: "Representative",
      customerRepGender: "Ông",
      customerRepTitle: "Giám đốc",
      partyAPhone: null,
      dhpEntity: "ke-toan",
      items: [{ name: "Dịch vụ kế toán", unit: "Tháng", period: "1", unitPrice: 2000000n }],
      note: null,
      parentContractId: null,
      refContractNo: null,
      refContractDate: null,
      addendumContent: null,
      accumulateToParent: false,
    });
    createdContractIds.push(contract.id);

    // Set contract status to ACTIVE
    await setContractStatus(mockActor, contract.id, "ACTIVE");

    // Try modifying customerType from DOANH_NGHIEP to HO_KINH_DOANH
    await expect(
      saveCustomer(mockActor, cust.id, {
        customerType: CustomerType.HO_KINH_DOANH, // Changed!
        identityCard: null,
        name: "Công ty Đang Hoạt Động",
        fileCode: cust.fileCode,
        taxCode: cust.taxCode ?? "",
        address: cust.address,
        businessField: cust.businessField,
        charterCapital: cust.charterCapital,
        establishedAt: cust.establishedAt,
        legalRepName: cust.legalRepName,
        legalRepTitle: cust.legalRepTitle,
        legalRepBirthday: cust.legalRepBirthday,
        serviceStatus: "ACTIVE",
        pipelineStage: null,
        statusEffectiveAt: null,
        pausedUntil: null,
        pauseReminderAt: null,
        assigneeId: null,
        managerId: null,
        serviceStartAt: null,
        executorId: null,
        scaleNote: null,
        needsReview: false,
        reviewNote: null,
        referenceCode: null,
        contactName: null,
        contactPhone: null,
        contactEmail: null,
        taskConfigJson: null,
        customFields: undefined,
        taxAgent: null,
        vatMethod: null,
        taxPeriod: null,
        serviceStartDate: null,
        firstTaxPeriod: null,
        accountingSoft: null,
        invoiceSoft: null,
        estimatedDocuments: null,
        employeeCount: null,
        hasPayrollBhxh: false,
        priorAccountingStatus: null,
        priorTaxObligation: null,
        onboardingStatus: null,
      })
    ).rejects.toThrow("Không thể thay đổi loại khách hàng vì đang có hợp đồng hoạt động (ACTIVE).");
  });
});
