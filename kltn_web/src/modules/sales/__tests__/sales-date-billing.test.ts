import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { prisma } from "@/lib/db";
import { CustomerType, LeadStatus } from "@prisma/client";
import { convertWonLeadToCustomerAndContractAction, getLeadConversionQuoteAction } from "../actions";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => ({
    user: {
      id: "mock-sales-date-user-id",
      email: "sales-date-test@example.com",
      name: "Sales Rep",
      role: "CEO",
    },
  })),
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn() }) }));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

describe("Sales Lead Conversion Without Billing Cycle & Standardized Date Tests (KLTN-SALES-008)", () => {
  let mockUser: { id: string };
  const createdCustomerIds: string[] = [];
  const createdLeadIds: string[] = [];

  beforeAll(async () => {
    mockUser = await prisma.user.create({
      data: {
        id: "mock-sales-date-user-id",
        email: "sales-date-test@example.com",
        name: "Sales Rep",
        passwordHash: "dummy-hash",
        role: "CEO",
      },
    });
  });

  afterAll(async () => {
    if (createdCustomerIds.length > 0) {
      await prisma.customerServiceContractLink.deleteMany({ where: { customerService: { customerId: { in: createdCustomerIds } } } });
      await prisma.customerService.deleteMany({ where: { customerId: { in: createdCustomerIds } } });
      await prisma.contractServiceItem.deleteMany({ where: { contract: { customerId: { in: createdCustomerIds } } } });
      await prisma.contract.deleteMany({ where: { customerId: { in: createdCustomerIds } } });
      await prisma.contact.deleteMany({ where: { customerId: { in: createdCustomerIds } } });
      await prisma.customer.deleteMany({
        where: { id: { in: createdCustomerIds } },
      });
    }
    if (createdLeadIds.length > 0) {
      await prisma.leadItem.deleteMany({ where: { leadId: { in: createdLeadIds } } });
      await prisma.lead.deleteMany({
        where: { id: { in: createdLeadIds } },
      });
    }
    await prisma.user.delete({
      where: { id: mockUser.id },
    });
  });

  it("converts won lead with standardized date and without billing cycle selection", async () => {
    // 1. Create a service catalog
    const catalog = await prisma.serviceCatalog.upsert({
      where: { code: "KTT_TEST_008" },
      update: {},
      create: {
        code: "KTT_TEST_008",
        name: "Kế toán thuế trọn gói Test 008",
        basePrice: 2000000,
        vatPercent: 8,
      },
    });

    // 2. Create a lead with survey info
    const lead = await prisma.lead.create({
      data: {
        title: "Cơ hội KLTN-SALES-008",
        companyName: "Công ty Cổ phần Công nghệ Chuẩn Ngày",
        customerType: CustomerType.DOANH_NGHIEP,
        taxCode: "0109988776",
        contactPhone: "0909988776",
        businessField: "Thương mại dịch vụ",
        taxPeriod: "THANG",
        firstTaxPeriod: "09/2026",
        estimatedDocuments: 20,
        value: 2500000n,
        status: LeadStatus.WAITING_SIGN,
        assigneeId: mockUser.id,
        items: {
          create: [
            {
              serviceCatalogId: catalog.id,
              serviceName: catalog.name,
              unitPrice: 2500000,
              billingType: "DINH_KY_THANG",
              amount: 2500000,
            },
          ],
        },
      },
      include: { items: true },
    });
    createdLeadIds.push(lead.id);

    // 3. Convert with the current saved quote and a standardized date.
    const quote = await getLeadConversionQuoteAction(lead.id);
    if (!quote.success) throw new Error(quote.error);
    const result = await convertWonLeadToCustomerAndContractAction(
      lead.id,
      CustomerType.DOANH_NGHIEP,
      "Công ty Cổ phần Công nghệ Chuẩn Ngày",
      "0109988776",
      {
        quoteHash: quote.data.quoteHash,
        serviceStartAt: "2026-08-01",
        legalRepName: "Nguyễn Văn Đại",
        legalRepTitle: "Giám đốc",
      }
    );

    expect(result.success).toBe(true);
    expect(result.customerId).toBeDefined();
    if (result.customerId) createdCustomerIds.push(result.customerId);

    // 4. Verify Customer data
    const customer = await prisma.customer.findUnique({
      where: { id: result.customerId! },
    });
    expect(customer).not.toBeNull();
    expect(customer?.serviceStatus).toBe("REVIEWING"); // Đang tiếp nhận & hoàn thiện hồ sơ
    expect(customer?.taxCode).toBe("0109988776");

    // 5. Verify CustomerService data (standardized date 2026-08-01, status PENDING, unitPrice 2500000)
    const service = await prisma.customerService.findFirst({
      where: { customerId: result.customerId!, serviceCatalogId: catalog.id },
    });
    expect(service).not.toBeNull();
    expect(service?.status).toBe("PENDING");
    expect(service?.active).toBe(false);
    expect(service?.startDate).toEqual(new Date("2026-08-01T00:00:00.000Z"));
    expect(Number(service?.negotiatedPrice)).toBe(2500000);
  });
});
