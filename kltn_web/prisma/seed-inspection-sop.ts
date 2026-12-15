import { PrismaClient, type Prisma } from "@prisma/client";

export async function standardizeInspectionSOP(prisma: Prisma.TransactionClient) {
  console.log("=== Bắt đầu Chuẩn hóa Quy trình SOP: Tư vấn & Đại diện giải trình thanh tra kiểm tra thuế ===");

  // 1. Tạo hoặc cập nhật TaskCategory ACC_GIAITRINH
  const category = await prisma.taskCategory.upsert({
    where: { code: "ACC_GIAITRINH" },
    update: {
      name: "Tư vấn & Đại diện giải trình thanh tra kiểm tra thuế",
      active: true,
      order: 2,
    },
    create: {
      code: "ACC_GIAITRINH",
      name: "Tư vấn & Đại diện giải trình thanh tra kiểm tra thuế",
      active: true,
      order: 2,
    },
  });
  console.log(`- Đã tạo/cập nhật TaskCategory: ${category.name} (${category.code}, id: ${category.id})`);

  // 2. Giai đoạn 1: Tiếp nhận & Chuẩn bị hồ sơ
  const stage1 = await prisma.taskStage.upsert({
    where: { id: `stage_gt_1_${category.id}` },
    update: {
      name: "Giai đoạn 1: Tiếp nhận & Chuẩn bị hồ sơ",
      order: 0,
      frequency: "VU_VIEC",
      active: true,
      categoryId: category.id,
    },
    create: {
      id: `stage_gt_1_${category.id}`,
      name: "Giai đoạn 1: Tiếp nhận & Chuẩn bị hồ sơ",
      order: 0,
      frequency: "VU_VIEC",
      active: true,
      categoryId: category.id,
    },
  });

  // 3. Giai đoạn 2: Thực hiện & Bảo vệ số liệu
  const stage2 = await prisma.taskStage.upsert({
    where: { id: `stage_gt_2_${category.id}` },
    update: {
      name: "Giai đoạn 2: Thực hiện & Bảo vệ số liệu",
      order: 1,
      frequency: "VU_VIEC",
      active: true,
      categoryId: category.id,
    },
    create: {
      id: `stage_gt_2_${category.id}`,
      name: "Giai đoạn 2: Thực hiện & Bảo vệ số liệu",
      order: 1,
      frequency: "VU_VIEC",
      active: true,
      categoryId: category.id,
    },
  });

  // 4. Giai đoạn 3: Kết luận & Bàn giao
  const stage3 = await prisma.taskStage.upsert({
    where: { id: `stage_gt_3_${category.id}` },
    update: {
      name: "Giai đoạn 3: Kết luận & Bàn giao kết quả",
      order: 2,
      frequency: "VU_VIEC",
      active: true,
      categoryId: category.id,
    },
    create: {
      id: `stage_gt_3_${category.id}`,
      name: "Giai đoạn 3: Kết luận & Bàn giao kết quả",
      order: 2,
      frequency: "VU_VIEC",
      active: true,
      categoryId: category.id,
    },
  });

  // Định nghĩa 7 templates chuẩn
  const templates = [
    // Giai đoạn 1
    {
      code: "GT-01",
      name: "Tiếp nhận Quyết định thanh tra & Kế hoạch làm việc của Thuế",
      groupCode: "AC",
      stageId: stage1.id,
      categoryId: category.id,
      sortOrder: 1,
      benchmarkHours: 2,
      isGate: false,
      requiresReview: false,
      appliesWhen: "always|one_off",
      checklists: [
        { title: "Tiếp nhận Quyết định thanh tra/kiểm tra thuế từ khách hàng", isRequired: true },
        { title: "Rà soát phạm vi, niên độ và nội dung thanh tra được công bố", isRequired: true },
        { title: "Lập danh sách đầu mối liên hệ của Đoàn thanh tra và khách hàng", isRequired: false },
      ],
    },
    {
      code: "GT-02",
      name: "Thu thập & Rà soát hồ sơ, chứng từ, sổ sách các niên độ thanh tra",
      groupCode: "AC",
      stageId: stage1.id,
      categoryId: category.id,
      sortOrder: 2,
      benchmarkHours: 8,
      isGate: false,
      requiresReview: false,
      appliesWhen: "always|one_off",
      checklists: [
        { title: "Thu thập Báo cáo tài chính, tờ khai VAT, Quyết toán TNDN/TNCN các năm", isRequired: true },
        { title: "Đối chiếu hóa đơn mua vào - bán ra với hệ thống eTax / HĐĐT", isRequired: true },
        { title: "Kiểm tra hợp đồng kinh tế, chứng từ thanh toán ngân hàng", isRequired: true },
      ],
    },
    {
      code: "GT-03",
      name: "Lập bảng giải trình các chỉ tiêu rủi ro & Chi phí có nguy cơ xuất toán",
      groupCode: "AC",
      stageId: stage1.id,
      categoryId: category.id,
      sortOrder: 3,
      benchmarkHours: 6,
      isGate: true,
      requiresReview: true,
      appliesWhen: "always|one_off",
      checklists: [
        { title: "Lập bảng tổng hợp các khoản chi phí rủi ro cao (tiếp khách, công tác, khấu hao)", isRequired: true },
        { title: "Chuẩn bị chứng từ bổ sung giải trình bảo vệ tính hợp lý hợp lệ", isRequired: true },
        { title: "Báo cáo và thống nhất phương án giải trình sơ bộ với khách hàng", isRequired: true },
      ],
    },
    // Giai đoạn 2
    {
      code: "GT-04",
      name: "Làm việc & Đại diện giải trình số liệu trực tiếp với Đoàn thanh tra thuế",
      groupCode: "AC",
      stageId: stage2.id,
      categoryId: category.id,
      sortOrder: 4,
      benchmarkHours: 12,
      isGate: false,
      requiresReview: false,
      appliesWhen: "always|one_off",
      checklists: [
        { title: "Tham gia các buổi làm việc trực tiếp với Đoàn thanh tra thuế", isRequired: true },
        { title: "Giải trình chi tiết từng nội dung chi phí, hóa đơn, doanh thu theo yêu cầu", isRequired: true },
        { title: "Ghi chép biên bản làm việc từng ngày và cập nhật cho khách hàng", isRequired: true },
      ],
    },
    {
      code: "GT-05",
      name: "Rà soát Dự thảo Biên bản thanh tra & Soạn văn bản giải trình bảo vệ số liệu",
      groupCode: "KS",
      stageId: stage2.id,
      categoryId: category.id,
      sortOrder: 5,
      benchmarkHours: 6,
      isGate: true,
      requiresReview: true,
      appliesWhen: "always|one_off",
      checklists: [
        { title: "Nhận Dự thảo Biên bản thanh tra và phân tích các khoản bị ấn định / truy thu", isRequired: true },
        { title: "Soạn công văn kiến nghị giảm trừ các khoản truy thu không xác đáng", isRequired: true },
        { title: "Thương lượng và thống nhất số liệu chốt cuối cùng với Trưởng đoàn thanh tra", isRequired: true },
      ],
    },
    // Giai đoạn 3
    {
      code: "GT-06",
      name: "Thống nhất Biên bản thanh tra chính thức & Quyết định xử lý thuế",
      groupCode: "KS",
      stageId: stage3.id,
      categoryId: category.id,
      sortOrder: 6,
      benchmarkHours: 4,
      isGate: true,
      requiresReview: true,
      appliesWhen: "always|one_off",
      checklists: [
        { title: "Ký xác nhận Biên bản thanh tra thuế chính thức", isRequired: true },
        { title: "Tiếp nhận Quyết định xử phạt vi phạm hành chính / Truy thu thuế (nếu có)", isRequired: true },
        { title: "Hướng dẫn khách hàng thủ tục nộp thuế bổ sung vào Kho bạc đúng hạn", isRequired: true },
      ],
    },
    {
      code: "GT-07",
      name: "Bàn giao kết quả & Toàn bộ hồ sơ giải trình thanh tra cho khách hàng",
      groupCode: "AC",
      stageId: stage3.id,
      categoryId: category.id,
      sortOrder: 7,
      benchmarkHours: 2,
      isGate: false,
      requiresReview: false,
      appliesWhen: "always|one_off",
      checklists: [
        { title: "Đóng gói toàn bộ hồ sơ thanh tra (bản cứng + file mềm scan)", isRequired: true },
        { title: "Lập biên bản bàn giao kết quả và hồ sơ cho khách hàng", isRequired: true },
        { title: "Tư vấn các biện pháp khắc phục sai sót sổ sách cho các niên độ sau", isRequired: false },
      ],
    },
  ];

  for (const t of templates) {
    const tmpl = await prisma.taskTemplate.upsert({
      where: { code: t.code },
      update: {
        name: t.name,
        groupCode: t.groupCode,
        stageId: t.stageId,
        categoryId: t.categoryId,
        sortOrder: t.sortOrder,
        benchmarkHours: t.benchmarkHours,
        isGate: t.isGate,
        requiresReview: t.requiresReview,
        appliesWhen: t.appliesWhen,
        active: true,
      },
      create: {
        code: t.code,
        name: t.name,
        groupCode: t.groupCode,
        stageId: t.stageId,
        categoryId: t.categoryId,
        sortOrder: t.sortOrder,
        benchmarkHours: t.benchmarkHours,
        isGate: t.isGate,
        requiresReview: t.requiresReview,
        appliesWhen: t.appliesWhen,
        active: true,
      },
    });

    const checklists = await prisma.taskTemplateChecklist.count({ where: { templateId: tmpl.id } });
    if (checklists === 0) {
      await prisma.taskTemplateChecklist.createMany({
        data: t.checklists.map((row, order) => ({ ...row, templateId: tmpl.id, order })),
      });
    }
  }
  console.log("- Đã cấu hình đủ 7 TaskTemplates kèm Checklist chuẩn nghiệp vụ.");

  // 5. Cập nhật taskCategoryId của SKU KT-GIAITRINH
  await prisma.serviceCatalog.updateMany({
    where: { code: "KT-GIAITRINH", taskCategoryId: null },
    data: { taskCategoryId: category.id },
  });
}

if (require.main === module) {
  const prisma = new PrismaClient();
  prisma.$transaction(standardizeInspectionSOP, { timeout: 30_000 })
    .catch((error) => { console.error(error); process.exitCode = 1; })
    .finally(() => prisma.$disconnect());
}
