import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { prisma } from "@/lib/db";
import { CustomerType, LeadStatus, ServiceStatus } from "@prisma/client";
import {
  convertWonLeadToCustomerAndContractAction,
  validateStatusTransition,
  updateLeadAction,
  createLeadAction,
  deleteLeadAction,
} from "../actions";
import { generateTasksForCustomer } from "../../ops/service";
import type { Actor } from "@/lib/actor";

vi.mock("server-only", () => ({}));

// Mock NextAuth authentication helper
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => ({
    user: {
      id: "mock-sales-user-id",
      email: "sales@example.com",
      name: "Sales Rep",
      role: "SALES",
    },
  })),
}));

// Mock next/cache revalidatePath
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn() }) }));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

describe("Sales Lead Conversion Unit Tests", () => {
  let mockUser: { id: string };
  let mockServiceCatalog: { id: string };
  const createdCustomerIds: string[] = [];
  const createdLeadIds: string[] = [];

  beforeAll(async () => {
    // Create a mock assignee user
    mockUser = await prisma.user.create({
      data: {
        id: "mock-sales-user-id",
        email: "sales@example.com",
        name: "Sales Rep",
        passwordHash: "dummy-hash",
        role: "SALES",
      },
    });

    // Create a mock service catalog
    mockServiceCatalog = await prisma.serviceCatalog.create({
      data: {
        code: `SVC_TEST_${Date.now().toString().slice(-4)}`,
        name: "Dịch vụ Báo cáo tài chính",
        category: "Kế toán",
        vatPercent: 8,
      },
    });
  });

  afterAll(async () => {
    if (createdLeadIds.length) {
      await prisma.auditLog.deleteMany({ where: {
        entityType: "Lead", entityId: { in: createdLeadIds },
        action: { in: ["sales.lead.create", "sales.lead.update", "sales.lead.delete", "sales.quote.save",
          "sales.quote.export_docx", "lead.convert", "lead.updateStatus", "lead.cancelItem", "lead.restoreItem"] },
      } });
    }
    // Clean up created contracts, contacts, customers, leads, and user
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
    await prisma.serviceCatalog.delete({
      where: { id: mockServiceCatalog.id },
    });
    await prisma.user.delete({
      where: { id: mockUser.id },
    });
  });

  // Helper to create a fully valid lead that satisfies validateStatusTransition
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function createValidLead(data: Record<string, any> = {}) {
    const lead = await prisma.lead.create({
      data: {
        title: "Cơ hội hợp tác kế toán",
        companyName: "Công ty Test ABC",
        taxCode: "0109876543",
        contactName: "Nguyễn Văn A",
        legalRepName: "Nguyễn Văn Đại",
        legalRepTitle: "Giám đốc",
        contactPhone: "0901234567",
        contactEmail: "test@abc.com",
        value: 10000000n,
        status: LeadStatus.NEW,
        address: "123 Đường Láng, Đống Đa, Hà Nội",
        businessField: "Bán lẻ quần áo",
        establishedAt: new Date("2020-05-15"),
        taxAgent: "Chi cục thuế Quận Đống Đa",
        priorAccountingStatus: "Mới thành lập",
        taxPeriod: "QUY",
        firstTaxPeriod: "08/2026",
        estimatedDocuments: 30,
        assigneeId: mockUser.id,
        vatPercent: 0,
        items: {
          create: [
            {
              serviceCatalogId: mockServiceCatalog.id,
              serviceName: "Dịch vụ báo cáo tài chính",
              unitPrice: 10000000n,
              quantity: 1,
              amount: 10000000n,
            }
          ]
        },
        ...data,
      },
    });
    createdLeadIds.push(lead.id);
    return lead;
  }

  it("should convert a won Lead to a DOANH_NGHIEP customer", async () => {
    // 1. Create a lead representing a business client
    const lead = await createValidLead({
      companyName: "Trần Văn Bình",
      taxCode: "0314999999",
      contactName: "Trần Văn Bình",
      contactPhone: "0901234567",
      contactEmail: "binh.tran@gmail.com",
    });

    // 2. Perform the conversion action
    const result = await convertWonLeadToCustomerAndContractAction(lead.id);
    if (!result.success) {
      console.log("TEST 1 FAILURE REASON:", result);
    }
    expect(result.success).toBe(true);
    expect(result.customerId).toBeDefined();
    createdCustomerIds.push(result.customerId!);

    // 3. Verify Customer record details
    const customer = await prisma.customer.findUnique({
      where: { id: result.customerId },
      include: { contacts: true, contracts: true },
    });
    expect(customer).toBeDefined();
    expect(customer?.customerType).toBe(CustomerType.DOANH_NGHIEP);
    expect(customer?.name).toBe("Trần Văn Bình");
    expect(customer?.taxCode).toBe("0314999999");
    expect(customer?.fileCode).toMatch(/^KH\d{4}$/);

    // 4. Verify Contact record details
    expect(customer?.legalRepName).toBe("Nguyễn Văn Đại");
    expect(customer?.legalRepTitle).toBe("Giám đốc");
    expect(customer?.contacts).toHaveLength(1);
    expect(customer?.contacts[0].name).toBe("Trần Văn Bình");
    expect(customer?.contacts[0].phone).toBe("0901234567");
    expect(customer?.contacts[0].email).toBe("binh.tran@gmail.com");

    // Handover creates a draft; service activation still waits for an effective contract.
    expect(customer?.contracts).toHaveLength(1);
    expect(customer?.contracts[0]).toMatchObject({ sourceLeadId: lead.id, status: "DRAFT" });
    const services = await prisma.customerService.findMany({ where: { customerId: customer!.id } });
    expect(services.length).toBeGreaterThan(0);
    expect(services[0].status).toBe("PENDING");
    expect(services[0].active).toBe(false);
  });

  it("should convert a won Household Lead to a HO_KINH_DOANH customer", async () => {
    // 1. Create a lead representing a household business
    const lead = await createValidLead({
      companyName: "Hộ kinh doanh Hoa Lan",
      taxCode: "0314888888",
      contactName: "Lê Văn Lan",
      contactPhone: "0907654321",
      customerType: CustomerType.HO_KINH_DOANH,
    });

    // 2. Convert lead
    const result = await convertWonLeadToCustomerAndContractAction(lead.id);
    if (!result.success) {
      console.log("TEST 2 FAILURE REASON:", result);
    }
    expect(result.success).toBe(true);
    createdCustomerIds.push(result.customerId!);

    // 3. Verify Customer record details
    const customer = await prisma.customer.findUnique({
      where: { id: result.customerId },
      include: { contracts: true },
    });
    expect(customer?.customerType).toBe(CustomerType.HO_KINH_DOANH);
    expect(customer?.name).toBe("Hộ kinh doanh Hoa Lan");
    expect(customer?.taxCode).toBe("0314888888");
    expect(customer?.contracts).toHaveLength(1);
    expect(customer?.contracts[0]).toMatchObject({ sourceLeadId: lead.id, status: "DRAFT" });
  });

  it("should reuse an existing customer when taxCode matches", async () => {
    const taxCode = "88" + Math.floor(10000000 + Math.random() * 90000000);
    // 1. Create an existing Enterprise customer
    const existingCustomer = await prisma.customer.create({
      data: {
        customerType: CustomerType.DOANH_NGHIEP,
        name: "Công ty ABC Việt Nam",
        taxCode: taxCode,
        fileCode: `KH_${Math.floor(1000 + Math.random() * 9000)}`,
      },
    });
    createdCustomerIds.push(existingCustomer.id);

    // 2. Create a lead with the same taxCode
    const lead = await createValidLead({
      companyName: "Công ty ABC Việt Nam",
      taxCode: taxCode,
    });

    // 3. Convert lead
    const result = await convertWonLeadToCustomerAndContractAction(lead.id);
    if (!result.success) {
      console.log("TEST 3 FAILURE REASON:", result);
    }
    expect(result.success).toBe(true);
    expect(result.customerId).toBe(existingCustomer.id); // Should reuse existing customer

    // Services remain PENDING under the existing customer while the contract is a draft.
    const services = await prisma.customerService.findMany({
      where: { customerId: existingCustomer.id },
    });
    expect(services.length).toBeGreaterThan(0);
    expect(services[0].status).toBe("PENDING");
  });

  it("should reuse an existing customer when phone or email matches", async () => {
    const contactPhone = "0933333333";
    const contactEmail = "test.duplicate@domain.com";

    // 1. Create an existing Customer and Contact
    const existingCustomer = await prisma.customer.create({
      data: {
        customerType: CustomerType.DOANH_NGHIEP,
        name: "Khách hàng Hiện Hữu",
        fileCode: "KH0100",
        taxCode: "0112233445",
      },
    });
    createdCustomerIds.push(existingCustomer.id);

    await prisma.contact.create({
      data: {
        customerId: existingCustomer.id,
        name: "Người Đại Diện",
        phone: contactPhone,
        email: contactEmail,
        isPrimary: true,
      },
    });

    // 2. Create a Lead with the same phone
    const lead = await createValidLead({
      contactPhone: contactPhone,
      taxCode: "0112233445",
    });

    // 3. Convert lead
    const result = await convertWonLeadToCustomerAndContractAction(lead.id);
    if (!result.success) {
      console.log("TEST 4 FAILURE REASON:", result);
    }
    expect(result.success).toBe(true);
    expect(result.customerId).toBe(existingCustomer.id); // Should resolve and reuse the customer by phone

    // Services remain PENDING until the draft becomes effective.
    const services = await prisma.customerService.findMany({
      where: { customerId: existingCustomer.id },
    });
    expect(services.length).toBeGreaterThan(0);
  });

  it("should create a separate customer when taxCode is different, even if phone or email matches", async () => {
    const contactPhone = "0944444444";
    const contactEmail = "shared.contact@domain.com";

    // 1. Create an existing Customer and Contact
    const existingCustomer = await prisma.customer.create({
      data: {
        customerType: CustomerType.DOANH_NGHIEP,
        name: "Công ty A Hiện Hữu",
        fileCode: `KH${Date.now().toString().slice(-4)}`,
        taxCode: "0112233445",
      },
    });
    createdCustomerIds.push(existingCustomer.id);

    await prisma.contact.create({
      data: {
        customerId: existingCustomer.id,
        name: "Kế toán dịch vụ chung",
        phone: contactPhone,
        email: contactEmail,
        isPrimary: true,
      },
    });

    // 2. Create a Lead with different taxCode but same phone/email
    const lead = await createValidLead({
      companyName: "Công ty B Mới",
      taxCode: "0119988776",
      contactPhone: contactPhone,
      contactEmail: contactEmail,
    });

    // 3. Convert lead
    const result = await convertWonLeadToCustomerAndContractAction(lead.id);
    expect(result.success).toBe(true);
    expect(result.customerId).toBeDefined();
    expect(result.customerId).not.toBe(existingCustomer.id); // Must be a NEW customer!
    createdCustomerIds.push(result.customerId!);

    const newCustomer = await prisma.customer.findUnique({
      where: { id: result.customerId },
      include: { contacts: true },
    });
    expect(newCustomer?.name).toBe("Công ty B Mới");
    expect(newCustomer?.taxCode).toBe("0119988776");
    expect(newCustomer?.contacts).toHaveLength(1);
    expect(newCustomer?.contacts[0].email).toBe(contactEmail);
  });

  it("should reuse the explicitly linked customer (via linkedCustomerId) and only create the contract", async () => {
    // 1. Create an existing Customer
    const existingCustomer = await prisma.customer.create({
      data: {
        customerType: CustomerType.DOANH_NGHIEP,
        name: "Khách hàng được Liên kết sẵn",
        taxCode: "0102030405",
        fileCode: "KH0101",
      },
    });
    createdCustomerIds.push(existingCustomer.id);

    // 2. Create a Lead linked to this customer
    const lead = await createValidLead({
      companyName: "Khách hàng được Liên kết sẵn",
      taxCode: "0102030405",
      linkedCustomerId: existingCustomer.id,
    });

    // 3. Convert lead
    const result = await convertWonLeadToCustomerAndContractAction(lead.id);
    if (!result.success) {
      console.log("TEST 5 FAILURE REASON:", result);
    }
    expect(result.success).toBe(true);
    expect(result.customerId).toBe(existingCustomer.id); // Should reuse

    // 4. Verify that CustomerServices were registered and no duplicate customer was created
    const services = await prisma.customerService.findMany({
      where: { customerId: existingCustomer.id },
    });
    expect(services.length).toBeGreaterThan(0);
  });

  it("should not auto-guess customerType from companyName containing 'hkd' and preserve DOANH_NGHIEP", async () => {
    // 1. Create a lead with customerType = DOANH_NGHIEP but companyName = "hkd Test Company"
    const lead = await createValidLead({
      companyName: "hkd Test Company",
      customerType: CustomerType.DOANH_NGHIEP,
      taxCode: "0109876544",
      contactPhone: "0901234568",
      contactEmail: "hkdtest@test.com",
    });

    // 2. Convert lead
    const result = await convertWonLeadToCustomerAndContractAction(lead.id);
    if (!result.success) {
      console.log("TEST 6 FAILURE REASON:", result);
    }
    expect(result.success).toBe(true);
    createdCustomerIds.push(result.customerId!);

    // 3. Verify Customer record is DOANH_NGHIEP, not HO_KINH_DOANH
    const customer = await prisma.customer.findUnique({
      where: { id: result.customerId },
    });
    expect(customer?.customerType).toBe(CustomerType.DOANH_NGHIEP);
    expect(customer?.name).toBe("hkd Test Company");
  });

  it("should allow lead transitions to QUALIFYING and block QUOTED without survey fields", async () => {
    // 1. Create a lead with only basic fields (no taxCode, no address, no taxAgent, no businessField, etc.)
    const lead = await prisma.lead.create({
      data: {
        title: "Lead Sơ Bộ Không Thuế",
        companyName: "Công ty ABC Sơ Bộ",
        contactName: "Nguyễn Văn Sơ Bộ",
        contactPhone: "0901112222",
        status: LeadStatus.NEW,
        customerType: CustomerType.DOANH_NGHIEP,
      },
    });
    createdLeadIds.push(lead.id);

    // 2. Validate transitions
    const transitionToQualifying = await validateStatusTransition(lead.id, LeadStatus.QUALIFYING);
    expect(transitionToQualifying.success).toBe(true);

    // Should block QUOTED because of missing businessField and taxPeriod survey fields
    const transitionToQuoted = await validateStatusTransition(lead.id, LeadStatus.QUOTED);
    expect(transitionToQuoted.success).toBe(false);
    expect(transitionToQuoted.error).toContain("khảo sát");
  });

  it("should block task generation for customers in LEAD status and require ACTIVE service status", async () => {
    // 1. Create a customer with serviceStatus: LEAD (Mới tiếp nhận)
    const customerLead = await prisma.customer.create({
      data: {
        name: "Khách hàng Mới Tiếp Nhận",
        taxCode: "0192837465",
        serviceStatus: ServiceStatus.LEAD,
        fileCode: "KH9999",
      },
    });
    createdCustomerIds.push(customerLead.id);

    // 2. Try to generate tasks -> should throw ValidationError because customer is not ACTIVE
    const actorCEO: Actor = { userId: mockUser.id, role: "CEO", roles: ["CEO"] };
    await expect(
      generateTasksForCustomer(actorCEO, customerLead.id, "2026-07")
    ).rejects.toThrow(/chưa ở trạng thái Đang hoạt động/);

    // 3. Update customer to ACTIVE but with no ACTIVE customer services
    await prisma.customer.update({
      where: { id: customerLead.id },
      data: { serviceStatus: ServiceStatus.ACTIVE },
    });

    const resultNoServices = await generateTasksForCustomer(actorCEO, customerLead.id, "2026-07");
    expect(resultNoServices.created).toBe(0);
  });

  it("should block updateLeadAction when lead is in QUOTED status but active quote items is 0", async () => {
    const lead = await prisma.lead.create({
      data: {
        title: "Deal Báo Giá Cần Chặn Lưu Rỗng",
        contactName: "Trần Văn Test",
        contactPhone: "0903334444",
        status: LeadStatus.QUOTED,
        customerType: CustomerType.DOANH_NGHIEP,
        businessField: "Thương mại",
        taxPeriod: "QUARTER",
        firstTaxPeriod: "Q3/2026",
        estimatedDocuments: 20,
      },
    });
    createdLeadIds.push(lead.id);

    const formData = new FormData();
    formData.append("title", "Deal Báo Giá Cần Chặn Lưu Rỗng");
    formData.append("customerType", CustomerType.DOANH_NGHIEP);
    formData.append("contactName", "Trần Văn Test");
    formData.append("contactPhone", "0903334444");
    formData.append("quoteItems", JSON.stringify([]));

    const res = await updateLeadAction(lead.id, formData);
    expect(res.success).toBe(false);
    expect(res.error).toContain("bắt buộc phải có ít nhất 1 dòng dịch vụ có hiệu lực");
  });

  it("should reject saving lead when hasPayrollBhxh is true but employeeCount is 0 or empty", async () => {
    const lead = await prisma.lead.create({
      data: {
        title: "Deal Kiểm Tra Bắt Buộc Số Lao Động",
        contactName: "Phạm Văn BHXH",
        contactPhone: "0905556666",
        status: LeadStatus.NEW,
        customerType: CustomerType.DOANH_NGHIEP,
      },
    });
    createdLeadIds.push(lead.id);

    const formData = new FormData();
    formData.append("title", "Deal Kiểm Tra Bắt Buộc Số Lao Động");
    formData.append("customerType", CustomerType.DOANH_NGHIEP);
    formData.append("contactName", "Phạm Văn BHXH");
    formData.append("contactPhone", "0905556666");
    formData.append("hasPayrollBhxh", "true");
    formData.append("employeeCount", "0");

    const res = await updateLeadAction(lead.id, formData);
    expect(res.success).toBe(false);
    expect(res.error).toContain("bắt buộc phải nhập số lượng lao động từ 1 trở lên");
  });

  it("should allow transitioning to QUOTED without firstTaxPeriod and estimatedDocuments when taxPeriod is KHONG_AP_DUNG", async () => {
    const lead = await createValidLead({
      status: LeadStatus.QUALIFYING,
      businessField: "Thương mại & Dịch vụ",
      taxPeriod: "KHONG_AP_DUNG",
      firstTaxPeriod: null,
      estimatedDocuments: null,
    });

    const res = await validateStatusTransition(lead.id, LeadStatus.QUOTED);
    expect(res.success).toBe(true);
  });

  it("should allow transitioning to QUOTED with zero estimated documents for a newly established business", async () => {
    const lead = await createValidLead({
      status: LeadStatus.QUALIFYING,
      businessField: "Thương mại & Dịch vụ",
      taxPeriod: "QUY",
      firstTaxPeriod: "Q4/2026",
      estimatedDocuments: 0,
    });

    const res = await validateStatusTransition(lead.id, LeadStatus.QUOTED);
    expect(res.success).toBe(true);
  });

  it("should reject transitioning to QUOTED when taxPeriod is periodic but firstTaxPeriod is missing", async () => {
    const lead = await createValidLead({
      status: LeadStatus.QUALIFYING,
      businessField: "Thương mại & Dịch vụ",
      taxPeriod: "QUY",
      firstTaxPeriod: null,
      estimatedDocuments: 30,
    });

    const res = await validateStatusTransition(lead.id, LeadStatus.QUOTED);
    expect(res.success).toBe(false);
    expect(res.error).toContain("yêu cầu chọn kỳ bắt đầu phục vụ");
  });

  describe("Existing Customer Lead Creation & MST validation", () => {
    let existingCust: { id: string; name: string; taxCode: string | null };

    beforeAll(async () => {
      existingCust = await prisma.customer.create({
        data: {
          name: "Công Ty Cũ Test MST Trùng",
          fileCode: `KH-DUP-${Date.now().toString().slice(-4)}`,
          taxCode: "0109998888",
          customerType: CustomerType.DOANH_NGHIEP,
          serviceStatus: ServiceStatus.ACTIVE,
          serviceYear: 2026,
        },
      });
      createdCustomerIds.push(existingCust.id);
    });

    it("should allow creating lead with existing customer MST when linkedCustomerId is provided", async () => {
      const formData = new FormData();
      formData.append("title", "Cơ hội bán thêm cho khách cũ");
      formData.append("customerType", CustomerType.DOANH_NGHIEP);
      formData.append("companyName", existingCust.name);
      formData.append("taxCode", "0109998888");
      formData.append("contactName", "Nguyễn Văn Đại Diện");
      formData.append("contactPhone", "0912345678");
      formData.append("linkedCustomerId", existingCust.id);
      formData.append("taxPeriod", "QUY");
      formData.append("firstTaxPeriod", "Q1/2026");
      formData.append("estimatedDocuments", "25");

      const res = await createLeadAction(formData);
      expect(res.success).toBe(true);
      if ("leadId" in res && res.leadId) createdLeadIds.push(res.leadId);
    });

    it("should reject creating lead with existing customer MST when linkedCustomerId is missing", async () => {
      const formData = new FormData();
      formData.append("title", "Cơ hội trùng MST không liên kết");
      formData.append("customerType", CustomerType.DOANH_NGHIEP);
      formData.append("companyName", "Tên Công Ty Khác Trùng MST");
      formData.append("taxCode", "0109998888");
      formData.append("contactName", "Nguyễn Văn A");
      formData.append("contactPhone", "0912345678");
      formData.append("taxPeriod", "QUY");
      formData.append("firstTaxPeriod", "Q1/2026");
      formData.append("estimatedDocuments", "25");

      const res = await createLeadAction(formData);
      expect(res.success).toBe(false);
      expect(res.error).toContain("Liên kết Khách hàng sẵn có");
    });

    it("should reject creating lead when taxCode belongs to a DIFFERENT customer than linkedCustomerId", async () => {
      const otherCust = await prisma.customer.create({
        data: {
          name: "Công Ty B Khác",
          fileCode: `KH-DIFF-${Date.now().toString().slice(-4)}`,
          taxCode: "0107776666",
          customerType: CustomerType.DOANH_NGHIEP,
          serviceStatus: ServiceStatus.ACTIVE,
          serviceYear: 2026,
        },
      });
      createdCustomerIds.push(otherCust.id);

      const formData = new FormData();
      formData.append("title", "Cơ hội nhầm MST khách khác");
      formData.append("customerType", CustomerType.DOANH_NGHIEP);
      formData.append("companyName", existingCust.name);
      formData.append("taxCode", "0107776666"); // Thuộc về otherCust, nhưng liên kết existingCust
      formData.append("contactName", "Nguyễn Văn A");
      formData.append("contactPhone", "0912345678");
      formData.append("linkedCustomerId", existingCust.id);

      const res = await createLeadAction(formData);
      expect(res.success).toBe(false);
      expect(res.error).toContain("thuộc về khách hàng khác");
    });

    it("should preserve and sync customFields and qualification metrics when converting lead to customer", async () => {
      const establishedDate = new Date("2021-05-15T00:00:00.000Z");
      const lead = await createValidLead({
        status: LeadStatus.QUALIFYING,
        businessField: "Thương mại quốc tế",
        establishedAt: establishedDate,
        taxPeriod: "THANG",
        firstTaxPeriod: "Tháng 05/2026",
        estimatedDocuments: 120,
        customFields: {
          annualRevenueRange: "ABOVE_50B",
          hasImportExport: true,
          hasBranchesOrPos: true,
        },
      });

      const res = await convertWonLeadToCustomerAndContractAction(lead.id);
      expect(res.success).toBe(true);
      expect(res.customerId).toBeDefined();

      if (res.customerId) {
        createdCustomerIds.push(res.customerId);
        const createdCustomer = await prisma.customer.findUnique({
          where: { id: res.customerId },
        });

        expect(createdCustomer).not.toBeNull();
        expect(createdCustomer?.establishedAt).toEqual(establishedDate);
        const cFields = createdCustomer?.customFields as Record<string, unknown>;
        expect(cFields).toBeDefined();
        expect(cFields.annualRevenueRange).toBe("ABOVE_50B");
        expect(cFields.hasImportExport).toBe(true);
        expect(cFields.hasBranchesOrPos).toBe(true);
      }
    });

    it("should reject invalid tax code length (e.g. 9 or 11 digits) upon creating lead", async () => {
      const formData = new FormData();
      formData.append("title", "Cơ hội thử nghiệm MST sai");
      formData.append("companyName", "Công ty MST Sai Độ Dài");
      formData.append("taxCode", "012345678"); // 9 số -> Sai độ dài
      formData.append("contactName", "Nguyễn Văn Test");
      formData.append("contactPhone", "0988776655");

      const res = await createLeadAction(formData);
      expect(res.success).toBe(false);
      expect(res.error).toContain("Mã số thuế / CCCD phải gồm 10, 12 hoặc 13 chữ số");
    });

    it("should accept 10 digits (DN), 12 digits (CCCD TT 90/2026), and 13 digits (branch) upon creating lead", async () => {
      const uniqueSuffix = Date.now().toString().slice(-6);

      // 1. 10 số (Doanh nghiệp)
      const form10 = new FormData();
      form10.append("title", `Test MST 10 so ${uniqueSuffix}`);
      form10.append("companyName", `Công ty 10 Số ${uniqueSuffix}`);
      form10.append("taxCode", `03${uniqueSuffix}12`); // 10 chữ số
      form10.append("contactName", "Nguyễn Đại Diện");
      form10.append("contactPhone", "0901234567");

      const res10 = await createLeadAction(form10);
      expect(res10.success).toBe(true);
      if ("leadId" in res10 && res10.leadId) createdLeadIds.push(res10.leadId);

      // 2. 12 số (CCCD cá nhân/HKD theo TT 90/2026)
      const form12 = new FormData();
      form12.append("title", `Test CCCD 12 so ${uniqueSuffix}`);
      form12.append("companyName", `Hộ kinh doanh ${uniqueSuffix}`);
      form12.append("taxCode", `0790${uniqueSuffix}12`); // 12 chữ số
      form12.append("contactName", "Chủ Hộ Kinh Doanh");
      form12.append("contactPhone", "0901234568");

      const res12 = await createLeadAction(form12);
      expect(res12.success).toBe(true);
      if ("leadId" in res12 && res12.leadId) {
        createdLeadIds.push(res12.leadId);
        const savedLead12 = await prisma.lead.findUnique({ where: { id: res12.leadId } });
        expect(savedLead12?.taxCode).toBe(`0790${uniqueSuffix}12`);
        expect(savedLead12?.identityCard).toBe(`0790${uniqueSuffix}12`);
      }

      // 3. 13 số có gạch ngang (Chi nhánh phụ thuộc)
      const form13 = new FormData();
      form13.append("title", `Test MST Chi nhánh 13 so ${uniqueSuffix}`);
      form13.append("companyName", `Chi nhánh Công ty ${uniqueSuffix}`);
      form13.append("taxCode", `03${uniqueSuffix}12-001`); // 13 chữ số có gạch
      form13.append("contactName", "Trưởng Chi Nhánh");
      form13.append("contactPhone", "0901234569");

      const res13 = await createLeadAction(form13);
      expect(res13.success).toBe(true);
      if ("leadId" in res13 && res13.leadId) createdLeadIds.push(res13.leadId);
    });

    it("should not fabricate a VAT method and defaults the accounting status for newly created leads", async () => {
      const form = new FormData();
      form.append("title", "Cơ hội kiểm tra mặc định Tab 2");
      form.append("companyName", "Doanh nghiệp Mới Khởi Tạo");
      form.append("contactName", "Lê Văn Mặc Định");
      form.append("contactPhone", "0933445566");

      const res = await createLeadAction(form);
      expect(res.success).toBe(true);
      expect(res).toHaveProperty("leadId", expect.any(String));

      if ("leadId" in res && res.leadId) {
        createdLeadIds.push(res.leadId);
        const savedLead = await prisma.lead.findUnique({ where: { id: res.leadId } });
        expect(savedLead?.vatMethod).toBeNull();
        expect(savedLead?.priorAccountingStatus).toBe("Chưa rõ tình trạng");
        const custom = savedLead?.customFields as Record<string, unknown>;
        expect(custom.annualRevenueRange).toBe("CHUA_RO");
        expect(custom.hasImportExport).toBe("CHUA_RO");
        expect(custom.hasBranchesOrPos).toBe("CHUA_RO");
        expect(custom.payrollBhxhStatus).toBe("CHUA_RO");
      }
    });

    it("should reject updateLeadAction when lead status is WON (KLTN-SALES-013)", async () => {
      const wonLead = await createValidLead({ status: LeadStatus.WON, title: "Cơ hội đã WON" });
      const form = new FormData();
      form.append("title", "Cố tình sửa Lead đã chốt");
      form.append("contactPhone", "0999888777");

      const res = await updateLeadAction(wonLead.id, form);
      expect(res.success).toBe(false);
      expect(res.error).toMatch(/đã chốt thành công và chuyển thành Khách hàng/i);
    });

    it("should reject deleteLeadAction when lead status is WON (KLTN-SALES-013)", async () => {
      const wonLead = await createValidLead({ status: LeadStatus.WON, title: "Cơ hội không thể xóa" });
      const res = await deleteLeadAction(wonLead.id);
      expect(res.success).toBe(false);
      expect(res.error).toMatch(/Không thể xóa cơ hội bán hàng đã chốt thành công/i);
    });
  });
});

