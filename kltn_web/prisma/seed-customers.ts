import type { CustomerType, LeadStatus, Prisma, ServiceStatus } from "@prisma/client";
import { contractActivationBlockReason } from "../src/modules/contract/activation";
import { assertServicesCovered, linkCoveredService, serviceContractCoverage } from "../src/modules/contract/service-coverage";
import { writeCustomerStatus } from "../src/modules/crm/status-history";
import { contractTotals } from "../src/modules/contract/totals";
import { createLeadContractDraft } from "../src/modules/sales/lead-contract";
import { determineWorkFrequency } from "../src/modules/sales/lib/billing-cycle-helper";
import { buildConversionQuote } from "../src/modules/sales/lib/conversion-quote";
import { getQuotedStageIssue } from "../src/modules/sales/lib/quote-readiness";
import { inferTaxPeriodFromQuoteItems } from "../src/modules/sales/lib/quote-tax-period";
import type { SeedEmployees } from "./seed-employees";
import { seedContractInvoice } from "./seed-finance";

const companyMonthly = "KT-DINH-KY-THANG";
const companyQuarterly = "KT-DINH-KY-QUY";
const householdQuarterly = "KT-HKD-QUY";

type Business = readonly [
  name: string, field: string, representative: string, address: string, documentsPerMonth: number,
  service: typeof companyMonthly | typeof companyQuarterly | typeof householdQuarterly,
];

const activeBusinesses: readonly Business[] = [
  ["Công ty TNHH Thiết bị Điện Minh An", "Phân phối thiết bị điện công nghiệp", "Nguyễn Minh Anh", "45 Nguyễn Trãi, Hà Nội", 180, companyMonthly],
  ["Hộ kinh doanh Bếp Nhà Mộc", "Cơm văn phòng và suất ăn giao tận nơi", "Trần Thị Mộc", "27 Hoàng Hoa Thám, Hà Nội", 55, householdQuarterly],
  ["Công ty TNHH Giải pháp Mây Hồng Hà", "Phần mềm quản lý kho", "Võ Thành Luân", "18 Duy Tân, Hà Nội", 42, companyQuarterly],
  ["Công ty TNHH Nội thất Sồi Lam", "Sản xuất và lắp đặt nội thất gỗ", "Phan Khánh Vân", "38 Vạn Phúc, Hà Nội", 90, companyQuarterly],
  ["Công ty TNHH Cơ khí Vạn Đạt", "Gia công cơ khí chính xác", "Đặng Đức Hòa", "16 Nguyễn Văn Linh, Hải Phòng", 170, companyMonthly],
  ["Công ty Cổ phần Bao bì An Miên", "Sản xuất bao bì giấy in theo đơn hàng", "Lê Bảo Yến", "14 Tân Tạo, TP. Hồ Chí Minh", 260, companyMonthly],
  ["Công ty TNHH Chuyển phát Hạc Giang", "Vận tải hàng hóa liên tỉnh", "Ngô Đức Trung", "121 Trường Chinh, Đà Nẵng", 225, companyMonthly],
  ["Hộ kinh doanh Cà phê Nhành Phố", "Cà phê rang xay và đồ uống", "Đinh Ngọc Mai", "52 Lý Tự Trọng, TP. Hồ Chí Minh", 75, householdQuarterly],
  ["Công ty TNHH Thực phẩm Vườn Bạc Hà", "Chế biến và đóng gói nông sản", "Bùi Anh Thư", "62 Phan Đình Phùng, Lâm Đồng", 110, companyQuarterly],
  ["Công ty TNHH Thiết kế Đường Nét An", "Tư vấn kiến trúc và thiết kế nội thất", "Lý Quốc Hưng", "11 Nguyễn Gia Thiều, Hà Nội", 35, companyQuarterly],
  ["Công ty TNHH Giáo dục Nhịp Cầu Nhỏ", "Đào tạo ngoại ngữ và kỹ năng", "Đỗ Thanh Phương", "89 Hai Bà Trưng, Huế", 65, companyQuarterly],
  ["Hộ kinh doanh Vườn Hoa Bìa Sách", "Hoa tươi, thiệp và quà tặng", "Cao Mỹ Linh", "30 Phan Xích Long, TP. Hồ Chí Minh", 28, householdQuarterly],
  ["Công ty TNHH Điện lạnh Nam Hải Đăng", "Bảo trì hệ thống điều hòa thương mại", "Trịnh Hoàng Tú", "26 Võ Chí Công, Hà Nội", 76, companyQuarterly],
  ["Công ty Cổ phần Kho vận Bến Đông", "Dịch vụ kho vận và lưu trữ hàng hóa", "Hoàng Thiên Long", "74 Hoàng Diệu, Đà Nẵng", 310, companyMonthly],
  ["Hộ kinh doanh Bánh Lúa Mơ", "Bánh mì thủ công và bánh ngọt", "Phạm Như Quỳnh", "45 Nguyễn Huệ, Huế", 49, householdQuarterly],
];

const otherCustomers: ReadonlyArray<{ status: Exclude<ServiceStatus, "ACTIVE">; businesses: readonly Business[]; reason: string }> = [
  { status: "LEAD", reason: "Hồ sơ mới tiếp nhận từ danh sách hội viên, đang hẹn khảo sát.", businesses: [
    ["Công ty TNHH Công nghệ Vệt Sáng", "Thiết kế website thương mại", "Trần Hải Yến", "41 Nguyễn Khang, Hà Nội", 28, companyQuarterly],
    ["Hộ kinh doanh Tạp hóa Gốc Me", "Bán lẻ thực phẩm đóng gói", "Phạm Tú Uyên", "19 Nguyễn Trường Tộ, Huế", 23, householdQuarterly],
    ["Công ty TNHH Chăm sóc Xe Đá Bạc", "Bảo dưỡng xe và phụ kiện", "Nguyễn Trọng Nghĩa", "112 Nguyễn Văn Cừ, Hà Nội", 69, companyQuarterly],
  ] },
  { status: "REVIEWING", reason: "Đã tiếp nhận thông tin ban đầu, đang đối chiếu hồ sơ đăng ký và sổ kỳ trước.", businesses: [
    ["Công ty TNHH Khuôn mẫu Bách Lâm", "Sản xuất khuôn nhựa", "Đặng Thu Hiền", "88 Tô Ngọc Vân, TP. Hồ Chí Minh", 82, companyQuarterly],
    ["Hộ kinh doanh Bún Cá Cửa Gió", "Phục vụ ăn sáng", "Vũ Thành Vinh", "37 Lê Lợi, Hải Phòng", 31, householdQuarterly],
    ["Công ty TNHH Sự kiện Lối Mở", "Thi công gian hàng và tổ chức hội nghị", "Đào Khánh Huyền", "81 Hoàng Văn Thụ, Đà Nẵng", 62, companyQuarterly],
  ] },
  { status: "PAUSED", reason: "Tạm dừng cung cấp dịch vụ trong thời gian khách thu hẹp hoạt động.", businesses: [
    ["Công ty TNHH In ấn Mực Nâu", "In nhãn và ấn phẩm thương mại", "Dương Việt Khoa", "19 Trần Quang Khải, Hà Nội", 67, companyQuarterly],
    ["Hộ kinh doanh Gốm Bờ Sông", "Bán lẻ đồ gốm thủ công", "Nguyễn Hà Giang", "25 Huyền Trân Công Chúa, Huế", 25, householdQuarterly],
    ["Công ty TNHH Vườn Ươm Sỏi Trắng", "Ươm cây giống và chăm sóc cảnh quan", "Lâm Tấn Dũng", "71 Lữ Gia, Lâm Đồng", 49, companyQuarterly],
  ] },
  { status: "CHURNED", reason: "Đã bàn giao sổ sách, chứng từ và đối soát trước khi ngừng phục vụ.", businesses: [
    ["Công ty TNHH Phụ kiện Mộc Châm", "Phân phối phụ kiện ngành gỗ", "Bùi Thanh Hải", "65 Trần Phú, Hải Phòng", 90, companyQuarterly],
    ["Hộ kinh doanh Bánh Cuốn Nếp Bàu", "Chế biến và bán bánh cuốn", "Đỗ Thanh Hằng", "21 Trần Cao Vân, Đà Nẵng", 32, householdQuarterly],
    ["Công ty TNHH Kim khí Sóng Vàng", "Phân phối vật tư kim khí", "Nguyễn Triều Dương", "49 Lê Văn Lương, Hà Nội", 127, companyQuarterly],
  ] },
  { status: "DISSOLVED", reason: "Đã hoàn tất bàn giao hồ sơ và ghi nhận đóng hồ sơ khách hàng.", businesses: [
    ["Công ty TNHH Truyền thông Mùa Hạ", "Sản xuất nội dung quảng cáo", "Cao Ánh Tuyết", "91 Thanh Nhàn, Hà Nội", 30, companyQuarterly],
    ["Công ty TNHH Dệt may Lam Thảo", "Gia công hàng may mặc", "Lương Thùy Chi", "59 Quốc lộ 13, TP. Hồ Chí Minh", 105, companyQuarterly],
    ["Công ty TNHH Dịch vụ Du lịch Bờ Cát", "Điều hành tour nội địa", "Ngô Hải Sơn", "96 Nguyễn Chí Thanh, Đà Nẵng", 45, companyQuarterly],
  ] },
];

const openPipeline: ReadonlyArray<{ status: Exclude<LeadStatus, "WON" | "NEW" | "QUALIFYING">; prospects: ReadonlyArray<{ business: Business; note: string }> }> = [
  { status: "LOST", prospects: [
    { business: ["Công ty TNHH Vận tải Mưa Rào", "Giao hàng nội thành", "Trần Đức Minh", "75 Võ Văn Kiệt, Đà Nẵng", 134, companyQuarterly], note: "Đã chọn tiếp tục với nhà cung cấp hiện tại đến hết năm." },
    { business: ["Công ty TNHH Cơ điện An Túc", "Lắp đặt hệ thống cơ điện", "Phan Nguyễn Hà", "12 Lê Trọng Tấn, Hà Nội", 97, companyQuarterly], note: "Tạm hoãn thuê ngoài để kiện toàn đội kế toán nội bộ." },
    { business: ["Hộ kinh doanh Tiệm trà Mộc Mây", "Đồ uống và trà đóng gói", "Vũ Thúy Hằng", "9 Đặng Thai Mai, Hà Nội", 34, householdQuarterly], note: "Khách dừng kế hoạch mở thêm cửa hàng và xin hủy báo giá." },
    { business: ["Công ty TNHH Hương liệu Bạch Chỉ", "Phân phối nguyên liệu thực phẩm", "Bạch Thanh Ngân", "62 Nguyễn Thị Minh Khai, TP. Hồ Chí Minh", 70, companyQuarterly], note: "Ngân sách quý tới thấp hơn phạm vi dịch vụ yêu cầu." },
    { business: ["Công ty TNHH Kỹ thuật Lưới Mới", "Thiết bị mạng và hạ tầng máy chủ", "Nguyễn Văn Lộc", "90 Tố Hữu, Hà Nội", 139, companyQuarterly], note: "Đã ký theo gói dịch vụ tập trung của công ty mẹ." },
  ] },
  { status: "QUOTED", prospects: [
    { business: ["Công ty TNHH Dịch vụ Giặt Xanh", "Giặt công nghiệp cho khách sạn", "Lê Mỹ Nhung", "118 Nguyễn Tất Thành, Đà Nẵng", 78, companyQuarterly], note: "Đề nghị chốt danh mục chứng từ điện tử trước buổi tiếp theo." },
    { business: ["Công ty TNHH Thương mại Hạt Điều Bùi", "Bán buôn hạt và thực phẩm khô", "Hà Minh Tân", "205 Trần Não, TP. Hồ Chí Minh", 181, companyMonthly], note: "Đã lập báo giá theo tháng, gồm đối chiếu ngân hàng và tồn kho." },
    { business: ["Hộ kinh doanh Kính Mắt Ven Đồi", "Bán lẻ kính mắt và tròng kính", "Nguyễn Khánh Hòa", "36 Trần Phú, Lâm Đồng", 39, householdQuarterly], note: "Báo giá theo quý dựa trên số chứng từ của một cửa hàng." },
    { business: ["Công ty TNHH Nha khoa Lộc Xuân", "Dịch vụ nha khoa", "Đào Thu Hương", "77 Lạc Long Quân, Hà Nội", 56, companyQuarterly], note: "Báo giá gồm rà soát hóa đơn và đối chiếu doanh thu theo cơ sở." },
    { business: ["Công ty Cổ phần Âm thanh Mặt Biển", "Phân phối thiết bị âm thanh", "Lương Việt Hải", "41 Trần Phú, Đà Nẵng", 208, companyMonthly], note: "Đã lập phương án đối chiếu doanh thu từ đại lý và bán trực tiếp." },
  ] },
  { status: "WAITING_SIGN", prospects: [
    { business: ["Công ty TNHH Kiến trúc Mái Chéo", "Tư vấn thiết kế nhà ở", "Trần Kim Phúc", "85 Điện Biên Phủ, Huế", 47, companyQuarterly], note: "Giám đốc đang xem điều khoản bàn giao sổ sách đầu kỳ." },
    { business: ["Công ty TNHH Chiếu sáng Thảo Nguyên", "Sản xuất và lắp đặt đèn thương mại", "Bùi Quốc Hậu", "69 Nguyễn Chí Thanh, Hà Nội", 205, companyMonthly], note: "Chờ phản hồi phương án tiếp nhận tài liệu theo tháng." },
    { business: ["Hộ kinh doanh Phụ liệu Tiệm Chỉ Nâu", "Bán lẻ vải và phụ liệu may", "Lý Vân Anh", "32 Lê Thánh Tôn, TP. Hồ Chí Minh", 32, householdQuarterly], note: "Chủ hộ đã nhận báo giá, chờ xác nhận đầu mối chứng từ." },
    { business: ["Công ty TNHH Dược liệu Đồi Sim", "Sơ chế và phân phối dược liệu", "Hoàng Quốc Sáng", "51 Phan Đình Phùng, Lâm Đồng", 86, companyQuarterly], note: "Chờ khách xác nhận hình thức theo dõi hàng tồn kho." },
    { business: ["Công ty TNHH Kho lạnh Cánh Buồm", "Cho thuê kho lạnh và giao nhận", "Lưu Thanh Tùng", "37 Lê Thánh Tông, Hải Phòng", 231, companyMonthly], note: "Hai bên đã thống nhất phí, khách đang xác nhận ngày ký." },
  ] },
];

const serviceStart = new Date("2026-10-01");
const serviceEnd = new Date("2027-09-30");

function businessData(business: Business, sequence: number) {
  const [name, businessField, legalRepName, address, estimatedDocuments, service] = business;
  const customerType: CustomerType = service === householdQuarterly ? "HO_KINH_DOANH" : "DOANH_NGHIEP";
  return {
    name, businessField, legalRepName, address, estimatedDocuments, customerType,
    // Namespace riêng cho mã định danh mô phỏng; email dùng miền .example.
    taxCode: `990870${String(sequence).padStart(4, "0")}`,
    legalRepTitle: customerType === "HO_KINH_DOANH" ? "Chủ hộ kinh doanh" : "Giám đốc",
    vatMethod: customerType === "HO_KINH_DOANH" ? "TRUC_TIEP" : "KHAU_TRU",
    taxPeriod: service === companyMonthly ? "THANG" : "QUY",
  };
}

export async function seedCustomersAndLeads(tx: Prisma.TransactionClient, employees: SeedEmployees) {
  const catalog = await tx.serviceCatalog.findMany({ where: {
    code: { in: [companyMonthly, companyQuarterly, householdQuarterly] }, active: true,
  } });
  const serviceCatalog = new Map(catalog.map((row) => [row.code, row]));

  async function createLead(business: Business, sequence: number, status: LeadStatus, note: string, linkedCustomerId?: string) {
    const { name, taxPeriod, ...profile } = businessData(business, sequence);
    const sku = serviceCatalog.get(business[5]);
    if (!sku?.taskCategoryId || !sku.billingCycles.includes(taxPeriod)) {
      throw new Error(`Danh mục thiếu cấu hình SOP hoặc chu kỳ cho ${business[5]}.`);
    }
    const won = status === "WON";
    const createdAt = new Date(won ? "2026-09-10" : "2026-11-06");
    const quoteDate = new Date(won ? "2026-09-21" : "2026-11-16");
    const quantity = taxPeriod === "THANG" ? 12 : 4;
    const unitPrice = sku.basePrice + BigInt(Math.floor((profile.estimatedDocuments + 20) / 50) * 150_000);
    const amount = unitPrice * BigInt(quantity);
    const contactEmail = `ke-toan.${sequence}@doanhnghiep.example`;
    const lead = await tx.lead.create({
      data: {
        ...profile, taxPeriod, companyName: name, contactName: profile.legalRepName, contactEmail,
        title: `Dịch vụ kế toán thuế ${taxPeriod === "THANG" ? "theo tháng" : "theo quý"} — ${name}`,
        status, note, linkedCustomerId, createdAt, updatedAt: quoteDate,
        source: sequence % 2 ? "Giới thiệu" : "Website",
        assigneeId: sequence % 2 ? employees.salesOne : employees.salesTwo,
        expectedCloseDate: new Date(won ? "2026-09-23" : status === "LOST" ? "2026-11-20" : "2026-12-04"),
        probability: won ? 100 : status === "LOST" ? 0 : status === "QUOTED" ? 55 : 80,
        lostReason: status === "LOST" ? note : null,
        firstTaxPeriod: taxPeriod === "THANG" ? (won ? "2026-10" : "2026-12") : (won ? "2026-Q4" : "2027-Q1"),
        vatPercent: sku.vatPercent,
        value: contractTotals(amount, sku.vatPercent).grossFee,
        paymentTerms: "Thanh toán phí theo từng kỳ, chậm nhất ngày 15 của tháng đầu kỳ.",
        items: { create: [{
          serviceCatalogId: sku.id, serviceName: sku.name,
          quantity, unitPrice, amount, billingType: `DINH_KY_${taxPeriod}`, vatPercent: sku.vatPercent,
          scopeIncluded: "Hạch toán chứng từ, đối chiếu số liệu và lập hồ sơ kê khai định kỳ.",
          scopeExcluded: "Quyết toán năm và giải trình thanh tra theo thỏa thuận riêng.",
          applicablePeriod: won ? "10/2026–09/2027" : taxPeriod === "THANG" ? "12/2026–11/2027" : "01/2027–12/2027",
          documentVolume: `${profile.estimatedDocuments} chứng từ/tháng`, createdAt: quoteDate,
        }] },
      },
      include: { items: true },
    });
    const quote = buildConversionQuote(lead);
    const stageIssue = getQuotedStageIssue(lead, inferTaxPeriodFromQuoteItems(lead.items, catalog));
    if (stageIssue || quote.issue || BigInt(quote.grandTotal) !== lead.value) {
      throw new Error(`Báo giá ${name} không hợp lệ: ${stageIssue?.message ?? quote.issue ?? "lệch giá trị"}`);
    }
    return { lead, quote, unitPrice, sku };
  }

  for (const [index, business] of activeBusinesses.entries()) {
    const sequence = index + 1;
    const profile = businessData(business, sequence);
    const signedAt = new Date(`2026-09-${23 + index % 6}`);
    const assignment = {
      managerId: employees.accountingManager,
      assigneeId: employees.senior,
      executorId: index % 2 ? employees.accountantTwo : employees.accountantOne,
    };
    const customer = await tx.customer.create({ data: {
      ...profile, ...assignment,
      fileCode: `KH${String(sequence).padStart(4, "0")}`,
      serviceStatus: "REVIEWING", pipelineStage: "ONBOARDING", onboardingStatus: "READY",
      serviceYear: 2026, serviceStartAt: serviceStart, serviceStartDate: serviceStart,
      firstTaxPeriod: profile.taxPeriod === "THANG" ? "2026-10" : "2026-Q4",
      createdAt: signedAt,
      contacts: { create: {
        name: profile.legalRepName, title: profile.legalRepTitle,
        email: `ke-toan.${sequence}@doanhnghiep.example`, isPrimary: true, createdAt: signedAt,
      } },
    } });
    const { lead, quote, unitPrice, sku } = await createLead(business, sequence, "WON",
      "Đã thống nhất phạm vi, giá dịch vụ và phương án nhận chứng từ. Bàn giao cho phòng Kế toán dịch vụ.", customer.id);
    const actorId = lead.assigneeId!;
    const draft = await createLeadContractDraft(tx, lead, customer, quote, actorId);
    const contract = await tx.contract.update({
      where: { id: draft.id },
      data: {
        status: "ACTIVE", templateKind: profile.customerType === "HO_KINH_DOANH" ? "hkd" : "company",
        signedAt, effectiveAt: serviceStart, expireAt: serviceEnd,
        serviceStartAt: serviceStart, serviceEndAt: serviceEnd, createdAt: signedAt,
      },
      include: { items: true, children: true },
    });
    const blocking = contractActivationBlockReason(contract, serviceStart);
    if (blocking) throw new Error(blocking);
    const coverage = serviceContractCoverage([contract], serviceStart);
    assertServicesCovered(coverage, [{ serviceCatalogId: sku.id, name: sku.name }]);

    const service = await tx.customerService.create({ data: {
      ...assignment, customerId: customer.id, serviceCatalogId: sku.id,
      billingCycle: profile.taxPeriod, workFrequency: determineWorkFrequency(profile.taxPeriod, sku.name),
      active: true, status: "ACTIVE", startDate: serviceStart, endDate: serviceEnd,
      negotiatedPrice: unitPrice, statusEffectiveAt: serviceStart, statusUpdatedById: employees.accountingManager,
      statusReason: `Kích hoạt theo hợp đồng ${contract.contractCode}`, createdAt: serviceStart,
    } });
    await linkCoveredService(tx, service, coverage, employees.accountingManager);
    await writeCustomerStatus(tx, customer, "ACTIVE", employees.accountingManager, {
      effectiveDate: serviceStart, changedAt: serviceStart,
      reasonDetail: `Hoàn tất bàn giao hồ sơ và kích hoạt theo hợp đồng ${contract.contractCode}.`,
    }, { onboardingStatus: "ACTIVE", pipelineStage: "CHOT" });
    await tx.auditLog.create({ data: {
      userId: actorId, entityType: "Lead", entityId: lead.id, action: "lead.convert",
      detail: JSON.stringify({ customerId: customer.id, contractId: contract.id }), createdAt: signedAt,
    } });

    await seedContractInvoice(tx, customer, contract, employees.finance, sequence);
  }

  let sequence = activeBusinesses.length;
  for (const { status, businesses, reason } of otherCustomers) {
    for (const business of businesses) {
      const profile = businessData(business, ++sequence);
      const createdAt = new Date("2026-08-12");
      const effectiveDate = new Date("2026-11-02");
      const paused = status === "PAUSED";
      const closed = status === "CHURNED" || status === "DISSOLVED";
      const fromStatus = closed ? (status === "DISSOLVED" ? "CHURNED" : "ACTIVE") : paused ? "ACTIVE" : "LEAD";
      const customer = await tx.customer.create({ data: {
        ...profile, fileCode: `KH${String(sequence).padStart(4, "0")}`, createdAt,
        serviceStatus: fromStatus, managerId: employees.accountingManager,
        assigneeId: status === "LEAD" ? null : employees.senior,
        pipelineStage: status === "LEAD" ? "TIEP_CAN" : status === "REVIEWING" ? "ONBOARDING" : null,
        onboardingStatus: status === "REVIEWING" ? "COLLECTING" : paused ? "PAUSED" : "PENDING",
        clientNote: reason,
        contacts: { create: { name: profile.legalRepName, title: profile.legalRepTitle,
          email: `ke-toan.${sequence}@doanhnghiep.example`, isPrimary: true, createdAt } },
      } });
      if (status === "LEAD") continue;
      await writeCustomerStatus(tx, customer, status, employees.accountingManager, {
        effectiveDate, changedAt: effectiveDate, reasonDetail: reason,
        ...(paused ? { reasonCategory: "Thu hẹp hoạt động", pausedUntil: new Date("2027-01-31"), pauseReminderAt: new Date("2027-01-20") } : {}),
        ...(status === "CHURNED" ? { reasonCategory: "Tự tổ chức kế toán",
          handoverChecklist: { token: "DONE", access: "DONE", records: "DONE", debt: "DONE" } } : {}),
        ...(status === "DISSOLVED" ? { dissolutionRef: `HS-GT-2026-${sequence}` } : {}),
      });
    }
  }

  for (const { status, prospects } of openPipeline) {
    for (const { business, note } of prospects) await createLead(business, ++sequence, status, note);
  }
}
