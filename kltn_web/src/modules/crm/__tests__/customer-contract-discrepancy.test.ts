import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { prisma } from "@/lib/db";
import { CustomerType, ServiceStatus } from "@prisma/client";
import {
  checkCustomerContractDiscrepancy,
  syncCustomerServicesFromContracts,
  getCustomerServicesWithContracts,
} from "../service";
import { setContractStatus } from "@/modules/contract/service";
import type { Actor } from "@/lib/actor";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/audit", () => ({
  audit: vi.fn(),
}));

describe("Customer Contract Discrepancy & Sync Tests (KLTN-CRM-006)", () => {
  let adminActor: Actor;
  let testCustomerId: string;
  let catalogService1Id: string;
  let catalogService2Id: string;
  let catalogService3Id: string;

  beforeAll(async () => {
    // 1. Tạo user Actor
    await prisma.user.deleteMany({ where: { id: "test-admin-kltn-006" } });
    const user = await prisma.user.create({
      data: {
        id: "test-admin-kltn-006",
        email: "admin-kltn006@example.com",
        name: "Test Admin 006",
        passwordHash: "dummy-hash",
        role: "CEO",
      },
    });
    adminActor = { userId: user.id, role: user.role, roles: [user.role] };

    // 2. Tìm hoặc tạo service catalog items
    let s1 = await prisma.serviceCatalog.findFirst({ where: { code: "KT-THANG" } });
    if (!s1) {
      s1 = await prisma.serviceCatalog.create({
        data: {
          code: "KT-THANG",
          name: "Kế toán thuế trọn gói tháng",
          category: "KE_TOAN_THUE",
          serviceType: "RECURRING",
          billingCycles: ["THANG"],
          basePrice: BigInt(1500000),
        },
      });
    }
    catalogService1Id = s1.id;

    let s2 = await prisma.serviceCatalog.findFirst({ where: { code: "BHXH-THANG" } });
    if (!s2) {
      s2 = await prisma.serviceCatalog.create({
        data: {
          code: "BHXH-THANG",
          name: "Bảo hiểm xã hội tháng",
          category: "BHXH_TIENLUONG",
          serviceType: "RECURRING",
          billingCycles: ["THANG"],
          basePrice: BigInt(500000),
        },
      });
    }
    catalogService2Id = s2.id;

    let s3 = await prisma.serviceCatalog.findFirst({ where: { code: "PL-CONG-BO" } });
    if (!s3) {
      s3 = await prisma.serviceCatalog.create({
        data: {
          code: "PL-CONG-BO",
          name: "Công bố thông tin",
          category: "PHAP_LY",
          serviceType: "ONE_OFF",
          billingCycles: ["VU_VIEC"],
          basePrice: BigInt(2000000),
        },
      });
    }
    catalogService3Id = s3.id;

    // 3. Tạo khách hàng thử nghiệm
    const customer = await prisma.customer.create({
      data: {
        name: "Công ty TNHH Thử nghiệm KLTN-CRM-006",
        customerType: CustomerType.DOANH_NGHIEP,
        fileCode: "TEST-CRM-006",
        serviceStatus: ServiceStatus.REVIEWING,
      },
    });
    testCustomerId = customer.id;
  });

  beforeEach(async () => {
    // Dọn dẹp CustomerService và Contract của testCustomerId trước mỗi test
    if (testCustomerId) {
      await prisma.customerService.deleteMany({ where: { customerId: testCustomerId } });
      const contracts = await prisma.contract.findMany({ where: { customerId: testCustomerId } });
      const contractIds = contracts.map((c) => c.id);
      if (contractIds.length > 0) {
        await prisma.contractServiceItem.deleteMany({ where: { contractId: { in: contractIds } } });
        await prisma.contract.deleteMany({ where: { id: { in: contractIds } } });
      }
    }
  });

  afterAll(async () => {
    // Dọn dẹp dữ liệu test
    if (testCustomerId) {
      await prisma.customerService.deleteMany({ where: { customerId: testCustomerId } });
      const contracts = await prisma.contract.findMany({ where: { customerId: testCustomerId } });
      const contractIds = contracts.map((c) => c.id);
      if (contractIds.length > 0) {
        await prisma.contractServiceItem.deleteMany({ where: { contractId: { in: contractIds } } });
        await prisma.contract.deleteMany({ where: { id: { in: contractIds } } });
      }
      await prisma.customer.deleteMany({ where: { id: testCustomerId } });
    }
    await prisma.user.deleteMany({ where: { id: adminActor.userId } });
  });

  it("1. Kịch bản 1: MISSING_SERVICES - HĐ ACTIVE có dịch vụ nhưng khách hàng chưa kích hoạt", async () => {
    // Tạo Hợp đồng ACTIVE với dịch vụ S1
    await prisma.contract.create({
      data: {
        customerId: testCustomerId,
        contractCode: "HD-KLTN-006-01",
        status: "ACTIVE",
        effectiveAt: new Date("2026-01-01"),
        items: {
          create: [
            {
              order: 1,
              serviceCatalogId: catalogService1Id,
              name: "Kế toán thuế trọn gói tháng",
              unitPrice: BigInt(1500000),
              amount: BigInt(1500000),
            },
          ],
        },
      },
    });

    // Lúc này khách hàng chưa có CustomerService nào
    const check1 = await checkCustomerContractDiscrepancy(adminActor, testCustomerId);
    expect(check1.hasDiscrepancy).toBe(true);
    expect(check1.type).toBe("MISSING_SERVICES");
    expect(check1.services.length).toBe(1);
    expect(check1.services[0].serviceCatalogId).toBe(catalogService1Id);
  });

  it("2. Kịch bản 4: UNAPPROVED_CONTRACT - Khách hàng có dịch vụ ACTIVE nhưng Hợp đồng chưa duyệt ACTIVE", async () => {
    // Tạo CustomerService ACTIVE cho dịch vụ S1
    await prisma.customerService.create({
      data: {
        customerId: testCustomerId,
        serviceCatalogId: catalogService1Id,
        billingCycle: "THANG",
        active: true,
        status: "ACTIVE",
      },
    });

    // Tạo Hợp đồng nhưng ở trạng thái DRAFT
    await prisma.contract.create({
      data: {
        customerId: testCustomerId,
        contractCode: "HD-KLTN-006-DRAFT",
        status: "DRAFT",
        effectiveAt: new Date("2026-01-01"),
        items: {
          create: [
            {
              order: 1,
              serviceCatalogId: catalogService1Id,
              name: "Kế toán thuế trọn gói tháng",
              unitPrice: BigInt(1500000),
              amount: BigInt(1500000),
            },
          ],
        },
      },
    });

    const check2 = await checkCustomerContractDiscrepancy(adminActor, testCustomerId);
    expect(check2.hasDiscrepancy).toBe(true);
    expect(check2.type).toBe("UNAPPROVED_CONTRACT");
  });

  it("3. Kịch bản 2: EXCESS_SERVICES - Phụ lục cắt giảm dịch vụ, dịch vụ cũ bên khách vẫn ACTIVE", async () => {
    // Bên khách hàng có 2 dịch vụ ACTIVE: S1 và S2
    await prisma.customerService.create({
      data: {
        customerId: testCustomerId,
        serviceCatalogId: catalogService1Id,
        billingCycle: "THANG",
        active: true,
        status: "ACTIVE",
      },
    });
    await prisma.customerService.create({
      data: {
        customerId: testCustomerId,
        serviceCatalogId: catalogService2Id,
        billingCycle: "THANG",
        active: true,
        status: "ACTIVE",
      },
    });

    // Hợp đồng ACTIVE mới chỉ có S1 (cắt giảm S2)
    await prisma.contract.create({
      data: {
        customerId: testCustomerId,
        contractCode: "HD-KLTN-006-PL",
        status: "ACTIVE",
        effectiveAt: new Date("2026-01-01"),
        items: {
          create: [
            {
              order: 1,
              serviceCatalogId: catalogService1Id,
              name: "Kế toán thuế trọn gói tháng",
              unitPrice: BigInt(1500000),
              amount: BigInt(1500000),
            },
          ],
        },
      },
    });

    const check3 = await checkCustomerContractDiscrepancy(adminActor, testCustomerId);
    expect(check3.hasDiscrepancy).toBe(true);
    expect(check3.type).toBe("EXCESS_SERVICES");
    expect(check3.services.length).toBe(1);
    expect(check3.services[0].serviceCatalogId).toBe(catalogService2Id);
  });

  it("4. Kịch bản 3: EXPIRED_CONTRACT_GRACE - HĐ hết hạn, dịch vụ vẫn ACTIVE (Cảnh báo tái ký, KHÔNG tự ngắt)", async () => {
    await prisma.customerService.create({
      data: {
        customerId: testCustomerId,
        serviceCatalogId: catalogService1Id,
        billingCycle: "THANG",
        active: true,
        status: "ACTIVE",
      },
    });

    // Hợp đồng ACTIVE nhưng expireAt là tháng trước
    const pastDate = new Date();
    pastDate.setMonth(pastDate.getMonth() - 1);
    await prisma.contract.create({
      data: {
        customerId: testCustomerId,
        contractCode: "HD-KLTN-006-EXPIRED",
        status: "ACTIVE",
        effectiveAt: new Date("2025-01-01"),
        expireAt: pastDate,
        items: {
          create: [
            {
              order: 1,
              serviceCatalogId: catalogService1Id,
              name: "Kế toán thuế trọn gói tháng",
              unitPrice: BigInt(1500000),
              amount: BigInt(1500000),
            },
          ],
        },
      },
    });

    const check4 = await checkCustomerContractDiscrepancy(adminActor, testCustomerId);
    expect(check4.hasDiscrepancy).toBe(true);
    expect(check4.type).toBe("EXPIRED_CONTRACT_GRACE");
  });

  it("5. Hàm syncCustomerServicesFromContracts đồng bộ an toàn: Kích hoạt dịch vụ thiếu, chuyển dịch vụ thừa sang ENDED, nâng cấp Customer lên ACTIVE", async () => {
    // Đảm bảo khách hàng đang ở REVIEWING
    await prisma.customer.update({
      where: { id: testCustomerId },
      data: { serviceStatus: ServiceStatus.REVIEWING, needsReview: true },
    });

    // Khách hàng hiện có S2 (ACTIVE)
    await prisma.customerService.create({
      data: {
        customerId: testCustomerId,
        serviceCatalogId: catalogService2Id,
        billingCycle: "THANG",
        active: true,
        status: "ACTIVE",
      },
    });

    // Hợp đồng ACTIVE lại có S1 và S3 (không có S2)
    await prisma.contract.create({
      data: {
        customerId: testCustomerId,
        contractCode: "HD-KLTN-006-SYNC",
        status: "ACTIVE",
        effectiveAt: new Date("2026-01-01"),
        items: {
          create: [
            {
              order: 1,
              serviceCatalogId: catalogService1Id,
              name: "Kế toán thuế trọn gói tháng",
              unitPrice: BigInt(1500000),
              amount: BigInt(1500000),
            },
            {
              order: 2,
              serviceCatalogId: catalogService3Id,
              name: "Công bố thông tin",
              unitPrice: BigInt(2000000),
              amount: BigInt(2000000),
            },
          ],
        },
      },
    });

    // Gọi hàm sync
    const syncRes = await syncCustomerServicesFromContracts(adminActor, testCustomerId);
    expect(syncRes.activatedCount).toBe(2); // S1 và S3 được kích hoạt
    expect(syncRes.deactivatedCount).toBe(1); // S2 được chuyển sang ENDED

    // Kiểm tra kết quả trong DB
    const services = await prisma.customerService.findMany({ where: { customerId: testCustomerId } });
    const s1Record = services.find((s) => s.serviceCatalogId === catalogService1Id);
    const s2Record = services.find((s) => s.serviceCatalogId === catalogService2Id);
    const s3Record = services.find((s) => s.serviceCatalogId === catalogService3Id);

    expect(s1Record?.status).toBe("ACTIVE");
    expect(s1Record?.active).toBe(true);

    expect(s3Record?.status).toBe("ACTIVE");
    expect(s3Record?.active).toBe(true);

    // S2 phải bị chuyển sang ENDED, KHÔNG bị delete cứng
    expect(s2Record?.status).toBe("ENDED");
    expect(s2Record?.active).toBe(false);

    // Khách hàng phải được chuyển sang ACTIVE và needsReview = false
    const updatedCustomer = await prisma.customer.findUnique({ where: { id: testCustomerId } });
    expect(updatedCustomer?.serviceStatus).toBe(ServiceStatus.ACTIVE);
    expect(updatedCustomer?.needsReview).toBe(false);
  });

  it("6. setContractStatus sang ACTIVE tự động kích hoạt trạng thái khách hàng đang LEAD/REVIEWING sang ACTIVE", async () => {
    // Đặt khách hàng về LEAD
    await prisma.customer.update({
      where: { id: testCustomerId },
      data: { serviceStatus: ServiceStatus.LEAD, needsReview: true },
    });

    const contract = await prisma.contract.create({
      data: {
        customerId: testCustomerId,
        contractCode: "HD-KLTN-006-CHANGE-STATUS",
        status: "DRAFT",
        effectiveAt: new Date("2026-01-01"),
      },
    });

    // Chuyển contract sang ACTIVE
    await setContractStatus(adminActor, contract.id, "ACTIVE");

    const updatedCustomer = await prisma.customer.findUnique({ where: { id: testCustomerId } });
    expect(updatedCustomer?.serviceStatus).toBe(ServiceStatus.ACTIVE);
    expect(updatedCustomer?.needsReview).toBe(false);
  });

  it("7. Cho phép nhân sự không phải là người quản lý/phụ trách (vd Sales có crm.view_all) đọc danh sách dịch vụ và kiểm tra discrepancy", async () => {
    // Tạo 1 sales user không phải assigneeId hay managerId của customer
    await prisma.user.deleteMany({ where: { id: "test-sales-reader-006" } });
    const salesUser = await prisma.user.create({
      data: {
        id: "test-sales-reader-006",
        email: "sales-reader-006@example.com",
        name: "Test Sales Reader 006",
        passwordHash: "dummy-hash",
        role: "SALES",
      },
    });
    const salesActor: Actor = { userId: salesUser.id, role: salesUser.role, roles: [salesUser.role] };

    // Đảm bảo testCustomerId không có salesUser làm manager hay assignee
    await prisma.customer.update({
      where: { id: testCustomerId },
      data: { managerId: null, assigneeId: null, executorId: null },
    });

    // Cả 2 hàm query phải chạy thành công không ném ForbiddenError
    const services = await getCustomerServicesWithContracts(salesActor, testCustomerId);
    expect(Array.isArray(services)).toBe(true);

    const discrepancy = await checkCustomerContractDiscrepancy(salesActor, testCustomerId);
    expect(discrepancy).toBeDefined();

    // Dọn dẹp user test
    await prisma.user.delete({ where: { id: "test-sales-reader-006" } });
  });
});
