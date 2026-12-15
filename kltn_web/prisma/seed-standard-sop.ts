import { PrismaClient, type Prisma } from "@prisma/client";

import { seedAccountingServices } from "./seed-accounting-services";

export async function standardizeAllSops(prisma: Prisma.TransactionClient) {

  // Chỉ khởi tạo mẫu SOP chưa có.
  async function upsertTemplates(
    categoryId: string,
    templates: Array<{
      code: string;
      name: string;
      groupCode: string;
      stageId: string;
      sortOrder: number;
      benchmarkHours: number;
      isGate?: boolean;
      requiresReview?: boolean;
      performerRole?: string;
      frequencyOverride?: string;
      appliesWhen?: string;
    }>
  ) {
    for (const t of templates) {
      await prisma.taskTemplate.upsert({
        where: { code: t.code },
        update: {},
        create: {
          code: t.code,
          name: t.name,
          groupCode: t.groupCode,
          stageId: t.stageId,
          categoryId,
          sortOrder: t.sortOrder,
          benchmarkHours: t.benchmarkHours,
          isGate: t.isGate ?? false,
          requiresReview: t.requiresReview ?? false,
          performerRole: t.performerRole ?? "ACCOUNTANT",
          frequencyOverride: t.frequencyOverride ?? null,
          appliesWhen: t.appliesWhen ?? "always",
          active: true,
        },
      });
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. TAX_ACCOUNTING: Kế toán thuế Doanh nghiệp (Tháng & Quý) — 3 Giai đoạn, 12 Bước
  // ─────────────────────────────────────────────────────────────────────────────
  const catTax = await prisma.taskCategory.upsert({
    where: { code: "TAX_ACCOUNTING" },
    update: {},
    create: { code: "TAX_ACCOUNTING", name: "Kế toán thuế trọn gói Doanh nghiệp", active: true, order: 1 },
  });

  const stageTax1 = await prisma.taskStage.upsert({
    where: { id: `stg_tax_1_${catTax.id}` },
    update: {},
    create: { id: `stg_tax_1_${catTax.id}`, name: "Giai đoạn 1 - Thu thập chứng từ & Hạch toán", order: 1, frequency: "THANG", enforcePrevGate: false, categoryId: catTax.id },
  });
  const stageTax2 = await prisma.taskStage.upsert({
    where: { id: `stg_tax_2_${catTax.id}` },
    update: {},
    create: { id: `stg_tax_2_${catTax.id}`, name: "Giai đoạn 2 - Kiểm soát sổ sách & Chốt kỳ", order: 2, frequency: "THANG", enforcePrevGate: true, categoryId: catTax.id },
  });
  const stageTax3 = await prisma.taskStage.upsert({
    where: { id: `stg_tax_3_${catTax.id}` },
    update: {},
    create: { id: `stg_tax_3_${catTax.id}`, name: "Giai đoạn 3 - Kê khai thuế & Bàn giao", order: 3, frequency: "THEO_KY_KE_KHAI_KHACH_HANG", enforcePrevGate: true, categoryId: catTax.id },
  });

  await upsertTemplates(catTax.id, [
    // GĐ1: Thu thập chứng từ & Hạch toán (Hàng tháng)
    {
      code: "AC-01", name: "Thu thập hóa đơn, chứng từ & sao kê ngân hàng", groupCode: "AC", stageId: stageTax1.id, sortOrder: 1, benchmarkHours: 1, isGate: true,
    },
    {
      code: "AC-02", name: "Kiểm tra hóa đơn đầu vào (tra cứu rủi ro eTax / NĐ123)", groupCode: "AC", stageId: stageTax1.id, sortOrder: 2, benchmarkHours: 1,
    },
    {
      code: "AC-03", name: "Hạch toán chứng từ mua - bán - ngân hàng - tiền mặt", groupCode: "AC", stageId: stageTax1.id, sortOrder: 3, benchmarkHours: 3,
    },
    {
      code: "AC-04", name: "Hạch toán lương, BHXH & các khoản trích nộp", groupCode: "AC", stageId: stageTax1.id, sortOrder: 4, benchmarkHours: 1,
    },

    // GĐ2: Kiểm soát sổ sách & Chốt kỳ (Hàng tháng)
    {
      code: "AC-05", name: "Đối chiếu công nợ (TK 131/331) & số dư ngân hàng (TK 112)", groupCode: "AC", stageId: stageTax2.id, sortOrder: 5, benchmarkHours: 1.5,
    },
    {
      code: "AC-06", name: "Tính giá vốn, trích khấu hao TSCĐ & phân bổ CCDC", groupCode: "AC", stageId: stageTax2.id, sortOrder: 6, benchmarkHours: 1.5,
    },
    {
      code: "AC-07", name: "Kiểm tra Bảng CĐPS & khóa sổ kế toán kỳ", groupCode: "AC", stageId: stageTax2.id, sortOrder: 7, benchmarkHours: 1, isGate: true,
    },

    // GĐ3: Kê khai thuế & Bàn giao (Theo kỳ khai Tháng hoặc Quý)
    {
      code: "TA-08", name: "Lập tờ khai thuế GTGT (01/GTGT)", groupCode: "TA", stageId: stageTax3.id, sortOrder: 8, benchmarkHours: 1.5,
      frequencyOverride: "THEO_KY_KE_KHAI_KHACH_HANG",
    },
    {
      code: "TA-09", name: "Lập tờ khai thuế TNCN (05/KK-TNCN) & tạm tính TNDN", groupCode: "TA", stageId: stageTax3.id, sortOrder: 9, benchmarkHours: 1.5,
      frequencyOverride: "THEO_KY_KE_KHAI_KHACH_HANG",
    },
    {
      code: "RS-10", name: "Soát xét hồ sơ khai thuế (Reviewer)", groupCode: "RS", stageId: stageTax3.id, sortOrder: 10, benchmarkHours: 0.5,
      requiresReview: true, performerRole: "REVIEWER", frequencyOverride: "THEO_KY_KE_KHAI_KHACH_HANG",
    },
    {
      code: "RS-11", name: "Ký số & nộp tờ khai qua eTax + đôn đốc nộp tiền thuế", groupCode: "RS", stageId: stageTax3.id, sortOrder: 11, benchmarkHours: 0.5, isGate: true,
      requiresReview: true, performerRole: "MANAGER", frequencyOverride: "THEO_KY_KE_KHAI_KHACH_HANG",
    },
    {
      code: "KS-12", name: "Lưu trữ hồ sơ & thông báo kết quả cho khách hàng", groupCode: "KS", stageId: stageTax3.id, sortOrder: 12, benchmarkHours: 0.5,
      frequencyOverride: "THEO_KY_KE_KHAI_KHACH_HANG",
    },
  ]);

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. ACC_BCTC_YEARLY: Báo cáo tài chính & Quyết toán năm — 3 Giai đoạn, 8 Bước
  // ─────────────────────────────────────────────────────────────────────────────
  const catBctc = await prisma.taskCategory.upsert({
    where: { code: "ACC_BCTC_YEARLY" },
    update: {},
    create: { code: "ACC_BCTC_YEARLY", name: "Báo cáo tài chính và quyết toán cuối năm", active: true, order: 2 },
  });

  const stageBctc1 = await prisma.taskStage.upsert({
    where: { id: `stg_bctc_1_${catBctc.id}` },
    update: {},
    create: { id: `stg_bctc_1_${catBctc.id}`, name: "Giai đoạn 1 - Khóa sổ kế toán & Kiểm kê cuối năm", order: 1, frequency: "NAM", enforcePrevGate: false, categoryId: catBctc.id },
  });
  const stageBctc2 = await prisma.taskStage.upsert({
    where: { id: `stg_bctc_2_${catBctc.id}` },
    update: {},
    create: { id: `stg_bctc_2_${catBctc.id}`, name: "Giai đoạn 2 - Lập BCTC & Tờ khai quyết toán thuế", order: 2, frequency: "NAM", enforcePrevGate: true, categoryId: catBctc.id },
  });
  const stageBctc3 = await prisma.taskStage.upsert({
    where: { id: `stg_bctc_3_${catBctc.id}` },
    update: {},
    create: { id: `stg_bctc_3_${catBctc.id}`, name: "Giai đoạn 3 - Ký duyệt, nộp & lưu trữ", order: 3, frequency: "NAM", enforcePrevGate: true, categoryId: catBctc.id },
  });

  await upsertTemplates(catBctc.id, [
    // GĐ1: Khóa sổ & Kiểm kê
    {
      code: "BCTC-01", name: "Đối chiếu công nợ, kiểm kê quỹ/kho/TSCĐ tại 31/12", groupCode: "AC", stageId: stageBctc1.id, sortOrder: 1, benchmarkHours: 2,
    },
    {
      code: "BCTC-02", name: "Trích khấu hao, dự phòng & bút toán kết chuyển cuối năm", groupCode: "AC", stageId: stageBctc1.id, sortOrder: 2, benchmarkHours: 2, isGate: true,
    },

    // GĐ2: Lập BCTC & Quyết toán
    {
      code: "BCTC-03", name: "Lập Bộ BCTC năm (B01a/B02/B03/B09-DNN theo TT133)", groupCode: "AC", stageId: stageBctc2.id, sortOrder: 3, benchmarkHours: 4,
    },
    {
      code: "BCTC-04", name: "Lập tờ khai quyết toán TNDN (03/TNDN) & TNCN (05/QTT)", groupCode: "TA", stageId: stageBctc2.id, sortOrder: 4, benchmarkHours: 3,
    },
    {
      code: "BCTC-05", name: "Soát xét tổng thể BCTC & Quyết toán (Reviewer)", groupCode: "RS", stageId: stageBctc2.id, sortOrder: 5, benchmarkHours: 2, isGate: true,
      requiresReview: true, performerRole: "REVIEWER",
    },

    // GĐ3: Ký duyệt, nộp & bàn giao
    {
      code: "BCTC-06", name: "Ký số & nộp BCTC + Quyết toán qua Thuedientu (trước 31/03)", groupCode: "RS", stageId: stageBctc3.id, sortOrder: 6, benchmarkHours: 1, isGate: true,
      requiresReview: true, performerRole: "MANAGER",
    },
    {
      code: "BCTC-07", name: "In đóng tập hệ thống sổ sách năm", groupCode: "AC", stageId: stageBctc3.id, sortOrder: 7, benchmarkHours: 2,
    },
    {
      code: "BCTC-08", name: "Bàn giao hồ sơ hoàn chỉnh cho khách hàng", groupCode: "KS", stageId: stageBctc3.id, sortOrder: 8, benchmarkHours: 1,
    },
  ]);

  // ─────────────────────────────────────────────────────────────────────────────
  // 3. ACC_HKD: Kế toán Hộ kinh doanh (Thông tư 88/2021 & TT 40/2021) — 3 Giai đoạn, 8 Bước
  // ─────────────────────────────────────────────────────────────────────────────
  const catHkd = await prisma.taskCategory.upsert({
    where: { code: "ACC_HKD" },
    update: {},
    create: { code: "ACC_HKD", name: "Kế toán thuế Hộ kinh doanh (Thông tư 88)", active: true, order: 3 },
  });

  const stageHkd1 = await prisma.taskStage.upsert({
    where: { id: `stg_hkd_1_${catHkd.id}` },
    update: {},
    create: { id: `stg_hkd_1_${catHkd.id}`, name: "Giai đoạn 1 - Thu thập chứng từ & Đối chiếu doanh thu", order: 1, frequency: "THANG", enforcePrevGate: false, categoryId: catHkd.id },
  });
  const stageHkd2 = await prisma.taskStage.upsert({
    where: { id: `stg_hkd_2_${catHkd.id}` },
    update: {},
    create: { id: `stg_hkd_2_${catHkd.id}`, name: "Giai đoạn 2 - Ghi sổ kế toán HKD theo TT88/2021", order: 2, frequency: "THANG", enforcePrevGate: true, categoryId: catHkd.id },
  });
  const stageHkd3 = await prisma.taskStage.upsert({
    where: { id: `stg_hkd_3_${catHkd.id}` },
    update: {},
    create: { id: `stg_hkd_3_${catHkd.id}`, name: "Giai đoạn 3 - Lập tờ khai & Nộp thuế", order: 3, frequency: "THEO_KY_KE_KHAI_KHACH_HANG", enforcePrevGate: true, categoryId: catHkd.id },
  });

  await upsertTemplates(catHkd.id, [
    // GĐ1: Thu thập chứng từ (Hàng tháng)
    {
      code: "HKD-01", name: "Thu thập hóa đơn, bảng kê mua hàng & dữ liệu bán lẻ", groupCode: "AC", stageId: stageHkd1.id, sortOrder: 1, benchmarkHours: 1, isGate: true,
    },
    {
      code: "HKD-02", name: "Đối chiếu doanh thu với tài khoản thanh toán / POS", groupCode: "AC", stageId: stageHkd1.id, sortOrder: 2, benchmarkHours: 1,
    },

    // GĐ2: Ghi sổ TT88 (Hàng tháng)
    {
      code: "HKD-03", name: "Ghi Sổ chi phí (S1-HKD) & Sổ doanh thu (S5-HKD)", groupCode: "AC", stageId: stageHkd2.id, sortOrder: 3, benchmarkHours: 1.5,
    },
    {
      code: "HKD-04", name: "Ghi Sổ tiền mặt (S3-HKD) & Sổ TGNH (S4-HKD)", groupCode: "AC", stageId: stageHkd2.id, sortOrder: 4, benchmarkHours: 1,
    },
    {
      code: "HKD-05", name: "Ghi Sổ nghĩa vụ thuế (S2-HKD) & Sổ hàng hóa (S6-HKD)", groupCode: "AC", stageId: stageHkd2.id, sortOrder: 5, benchmarkHours: 1.5, isGate: true,
    },

    // GĐ3: Lập tờ khai & Nộp thuế (Theo kỳ khai Tháng hoặc Quý)
    {
      code: "HKD-06", name: "Lập Tờ khai thuế Mẫu 01/CNKD (TT40/2021)", groupCode: "TA", stageId: stageHkd3.id, sortOrder: 6, benchmarkHours: 1.5,
      frequencyOverride: "THEO_KY_KE_KHAI_KHACH_HANG",
    },
    {
      code: "HKD-07", name: "Soát xét doanh thu & số thuế GTGT/TNCN (Reviewer)", groupCode: "RS", stageId: stageHkd3.id, sortOrder: 7, benchmarkHours: 0.5, isGate: true,
      requiresReview: true, performerRole: "REVIEWER", frequencyOverride: "THEO_KY_KE_KHAI_KHACH_HANG",
    },
    {
      code: "HKD-08", name: "Nộp tờ khai qua Thuedientu & thông báo chủ hộ nộp tiền", groupCode: "TA", stageId: stageHkd3.id, sortOrder: 8, benchmarkHours: 0.5,
      frequencyOverride: "THEO_KY_KE_KHAI_KHACH_HANG",
    },
  ]);

}

if (require.main === module) {
  const prisma = new PrismaClient();
  prisma.$transaction(async (tx) => {
    await standardizeAllSops(tx);
    await seedAccountingServices(tx);
  }, { timeout: 30_000 })
    .catch((error) => { console.error(error); process.exitCode = 1; })
    .finally(() => prisma.$disconnect());
}
