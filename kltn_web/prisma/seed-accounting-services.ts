import { PrismaClient, ServiceType, TaxPeriodType, type Prisma } from "@prisma/client";

export const ACCOUNTING_TAX_SERVICES = [
  // ─── 1. KẾ TOÁN THUẾ TRỌN GÓI DOANH NGHIỆP ───
  {
    code: "KT-DINH-KY-THANG",
    name: "Kế toán thuế trọn gói theo tháng (Doanh nghiệp)",
    category: "KE_TOAN_THUE",
    description: "Kê khai thuế GTGT, TNCN theo tháng; hạch toán sổ sách chứng từ, đối chiếu ngân hàng và lập báo cáo quản trị.",
    basePrice: 4000000n,
    unit: "Tháng",
    active: true,
    serviceType: ServiceType.RECURRING,
    taxPeriodType: TaxPeriodType.MONTHLY,
    billingCycles: ["THANG"],
    vatPercent: 8,
    tags: ["KE_TOAN_THUE", "monthly", "RECURRING", "MONTHLY", "DOANH_NGHIEP"],
  },
  {
    code: "KT-DINH-KY-QUY",
    name: "Kế toán thuế trọn gói theo quý (Doanh nghiệp)",
    category: "KE_TOAN_THUE",
    description: "Kê khai thuế GTGT, TNCN và theo dõi nghĩa vụ thuế TNDN theo quý; hạch toán sổ sách kế toán định kỳ hàng tháng.",
    basePrice: 7000000n,
    unit: "Quý",
    active: true,
    serviceType: ServiceType.RECURRING,
    taxPeriodType: TaxPeriodType.QUARTERLY,
    billingCycles: ["QUY"],
    vatPercent: 8,
    tags: ["KE_TOAN_THUE", "quarterly", "RECURRING", "QUARTERLY", "DOANH_NGHIEP"],
  },

  // ─── 2. KẾ TOÁN THUẾ HỘ KINH DOANH ───
  {
    code: "KT-HKD-THANG",
    name: "Kế toán thuế Hộ kinh doanh theo tháng",
    category: "KE_TOAN_THUE",
    description: "Ghi sổ, đối chiếu doanh thu và lập hồ sơ khai thuế theo tháng cho hộ kinh doanh.",
    basePrice: 2000000n,
    unit: "Tháng",
    active: true,
    serviceType: ServiceType.RECURRING,
    taxPeriodType: TaxPeriodType.MONTHLY,
    billingCycles: ["THANG"],
    vatPercent: 8,
    tags: ["KE_TOAN_THUE", "monthly", "RECURRING", "HKD"],
  },
  {
    code: "KT-HKD-QUY",
    name: "Kế toán thuế Hộ kinh doanh theo quý",
    category: "KE_TOAN_THUE",
    description: "Ghi sổ, đối chiếu doanh thu và lập hồ sơ khai thuế theo quý cho hộ kinh doanh.",
    basePrice: 3000000n,
    unit: "Quý",
    active: true,
    serviceType: ServiceType.RECURRING,
    taxPeriodType: TaxPeriodType.QUARTERLY,
    billingCycles: ["QUY"],
    vatPercent: 8,
    tags: ["KE_TOAN_THUE", "quarterly", "RECURRING", "HKD"],
  },

  // ─── 3. BÁO CÁO TÀI CHÍNH & QUYẾT TOÁN CUỐI NĂM ───
  {
    code: "KT-BCTC-QTN",
    name: "Báo cáo tài chính và quyết toán cuối năm",
    category: "KE_TOAN_THUE",
    description: "Khóa sổ kế toán năm, lập báo cáo tài chính và hồ sơ quyết toán thuế theo chế độ áp dụng cho khách hàng.",
    basePrice: 12000000n,
    unit: "Năm",
    active: true,
    serviceType: ServiceType.YEARLY,
    taxPeriodType: TaxPeriodType.YEARLY,
    billingCycles: ["NAM"],
    vatPercent: 8,
    tags: ["KE_TOAN_THUE", "yearly", "YEARLY", "BCTC"],
  },
];

const sopCategoryByService: Record<string, string> = {
  "KT-DINH-KY-THANG": "TAX_ACCOUNTING",
  "KT-DINH-KY-QUY": "TAX_ACCOUNTING",
  "KT-HKD-THANG": "ACC_HKD",
  "KT-HKD-QUY": "ACC_HKD",
  "KT-BCTC-QTN": "ACC_BCTC_YEARLY",
};

export async function seedAccountingServices(tx: Prisma.TransactionClient) {
  const categories = await tx.taskCategory.findMany({
    where: { code: { in: [...new Set(Object.values(sopCategoryByService))] } },
    select: { id: true, code: true },
  });
  const categoryIds = new Map(categories.map(({ id, code }) => [code, id]));

  for (const service of ACCOUNTING_TAX_SERVICES) {
    const taskCategoryId = categoryIds.get(sopCategoryByService[service.code]);
    await tx.serviceCatalog.upsert({ where: { code: service.code }, update: {}, create: { ...service, taskCategoryId } });
    if (taskCategoryId) {
      await tx.serviceCatalog.updateMany({ where: { code: service.code, taskCategoryId: null }, data: { taskCategoryId } });
    }
  }
}

if (require.main === module) {
  const prisma = new PrismaClient();
  prisma.$transaction(seedAccountingServices)
    .catch((error) => { console.error(error); process.exitCode = 1; })
    .finally(() => prisma.$disconnect());
}
