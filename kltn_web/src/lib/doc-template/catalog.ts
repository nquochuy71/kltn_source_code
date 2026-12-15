// DANH MỤC MẪU .docx người dùng tự thay được cho Hợp đồng dịch vụ & Phụ lục.
// Nguồn sự thật cho: Bảng tra cứu biến, bộ kiểm tra file tải lên, và tên file mẫu gốc.

export type TemplateOwner = "contract" | "quote";

export type TemplateVar = {
  name: string;
  label: string;
  /// Biến nằm TRONG vòng lặp nào (vd "services", "hr_services")
  loop?: string;
};

export type TemplateDef = {
  key: string;
  label: string;
  desc: string;
  owner: TemplateOwner;
  /// Tên file mẫu GỐC trong public/templates — bản khôi phục mặc định
  staticFile: string;
  /// Thẻ cốt lõi của RIÊNG mẫu này (thiếu -> cảnh báo)
  required: string[];
  /// Tên vòng lặp / khối điều kiện hợp lệ: {{#ten}}...{{/ten}}
  sections: string[];
  vars: TemplateVar[];
};

// ── Biến Bên A / Bên B / Tài chính hợp đồng dịch vụ ─────────
const CUSTOMER_VARS: TemplateVar[] = [
  { name: "contract_number", label: "Số hợp đồng" },
  { name: "contract_day", label: "Ngày ký (2 chữ số)" },
  { name: "contract_month", label: "Tháng ký (2 chữ số)" },
  { name: "contract_year", label: "Năm ký (4 chữ số)" },
  // Bên A = KHÁCH HÀNG
  { name: "party_a_name", label: "Bên A — Tên khách hàng (IN HOA)" },
  { name: "party_a_address", label: "Bên A — Địa chỉ trụ sở" },
  { name: "party_a_tax_code", label: "Bên A — Mã số thuế" },
  { name: "party_a_phone", label: "Bên A — Số điện thoại" },
  { name: "party_a_rep_gender", label: "Bên A — Danh xưng người đại diện (Ông/Bà)" },
  { name: "party_a_rep_name", label: "Bên A — Tên người đại diện (IN HOA)" },
  { name: "party_a_rep_title", label: "Bên A — Chức vụ người đại diện" },
  // Bên B = DHP
  { name: "party_b_name", label: "Bên B — Tên pháp nhân DHP" },
  { name: "party_b_tax_code", label: "Bên B — Mã số thuế DHP" },
  { name: "party_b_address", label: "Bên B — Địa chỉ DHP" },
  { name: "party_b_branch", label: "Bên B — Chi nhánh" },
  { name: "party_b_phone", label: "Bên B — Số điện thoại DHP" },
  { name: "party_b_email", label: "Bên B — Email DHP" },
  { name: "party_b_rep", label: "Bên B — Người đại diện DHP" },
  { name: "party_b_rep_title", label: "Bên B — Chức vụ người đại diện" },
  // Thời gian
  { name: "service_start_month", label: "Tháng bắt đầu dịch vụ (2 chữ số)" },
  { name: "service_start_year", label: "Năm bắt đầu dịch vụ" },
  { name: "service_start_month_year", label: "Tháng/năm bắt đầu dịch vụ (MM/YYYY)" },
  { name: "service_finish_month_year", label: "Tháng/năm kết thúc dịch vụ (MM/YYYY)" },
  // Tiền & Thuế
  { name: "total_before_vat", label: "Cộng tiền dịch vụ (chưa VAT)" },
  { name: "vat_rate", label: "Thuế suất VAT (vd 08%)" },
  { name: "vat_amount", label: "Tiền thuế VAT" },
  { name: "grand_total", label: "Tổng cộng thanh toán" },
  { name: "amount_in_words", label: "Tổng tiền bằng chữ" },
  // Dòng dịch vụ ở cấp gốc (dành cho mẫu không dùng vòng lặp)
  { name: "item_index", label: "Số thứ tự dòng dịch vụ" },
  { name: "item_name", label: "Tên dịch vụ" },
  { name: "item_unit", label: "Đơn vị tính (mặc định: Tháng)" },
  { name: "item_period", label: "Thời gian áp dụng dịch vụ" },
  { name: "item_price", label: "Đơn giá" },
  { name: "item_amount", label: "Thành tiền" },
  // Khối vòng lặp
  { name: "services", label: "VÒNG LẶP bảng dịch vụ: {{#services}}…{{/services}}" },
  { name: "hr_services", label: "VÒNG LẶP dịch vụ nhân sự (phụ lục HR): {{#hr_services}}{{service_name}}{{/hr_services}}" },
];

const SERVICES_LOOP_VARS: TemplateVar[] = [
  { name: "item_index", label: "Số thứ tự dòng", loop: "services" },
  { name: "item_name", label: "Tên dịch vụ", loop: "services" },
  { name: "name_lines", label: "Tên dịch vụ tách dòng (dùng {{#name_lines}}{{text}}{{/name_lines}})", loop: "services" },
  { name: "item_unit", label: "Đơn vị tính", loop: "services" },
  { name: "item_period", label: "Thời gian áp dụng", loop: "services" },
  { name: "item_price", label: "Đơn giá", loop: "services" },
  { name: "item_amount", label: "Thành tiền", loop: "services" },
  { name: "total_before_vat", label: "Thành tiền chưa VAT của dòng", loop: "services" },
  { name: "adj_direction", label: "Hướng điều chỉnh phí (tăng/giảm/thay đổi)", loop: "services" },
  { name: "adj_period_type", label: "Cụm thời hạn điều chỉnh", loop: "services" },
  { name: "service_finish_month_year", label: "Tháng/năm kết thúc", loop: "services" },
];

const ADDENDUM_VARS: TemplateVar[] = [
  { name: "ref_contract_number", label: "Số hợp đồng gốc được điều chỉnh" },
  { name: "ref_contract_date", label: "Ngày ký hợp đồng gốc (dd/mm/yyyy)" },
  { name: "modified_content", label: "Nội dung điều chỉnh (văn bản tự do)" },
  { name: "adj_direction", label: "Hướng điều chỉnh phí (tăng/giảm/thay đổi)" },
  { name: "adj_period_type", label: "Cụm thời hạn: 'cho đến hết tháng' hoặc 'cho đến khi có phụ lục mới'" },
  { name: "old_vat_rate", label: "Thuế suất VAT cũ (vd 08)" },
  { name: "new_vat_rate", label: "Thuế suất VAT mới (vd 10)" },
];

const HR_ADDENDUM_VARS: TemplateVar[] = [
  { name: "employee_range", label: "Quy mô lao động (vd 'từ 10 đến 20 người')" },
  { name: "service_name", label: "Tên dịch vụ nhân sự con", loop: "hr_services" },
];

const CUSTOMER_ALL_VARS: TemplateVar[] = [
  ...["signed_day", "signed_month", "signed_year", "party_a_rep", "ref_contract_no", "addendum_content", "effective_date", "expire_date", "payment_terms", "addendum_purpose"].map((name) => ({ name, label: name })),
  { name: "item_unit_price", label: "Đơn giá chưa VAT", loop: "services" },
  ...CUSTOMER_VARS,
  ...ADDENDUM_VARS,
  ...HR_ADDENDUM_VARS,
  ...SERVICES_LOOP_VARS,
];

const CUSTOMER_SECTIONS = ["services", "name_lines", "hr_services"];

export const TAG_ALIASES: Record<string, string> = {
  ten_doanh_nghiep: "party_a_name",
  ten_khach_hang: "party_a_name",
  ten_cong_ty: "party_a_name",
  ma_so_thue: "party_a_tax_code",
  dia_chi: "party_a_address",
  so_hop_dong: "contract_number",
  tong_cong: "grand_total",
  bang_chu: "amount_in_words",
  tong_tien: "grand_total",
  dai_dien: "party_a_rep_name",
  chuc_vu: "party_a_rep_title",
  so_dien_thoai: "party_a_phone",
  so_hd_goc: "ref_contract_number",
  ngay_hd_goc: "ref_contract_date",
};

export const TEMPLATES: TemplateDef[] = [
  {
    key: "quote",
    label: "Báo giá dịch vụ",
    desc: "Mẫu Word có bảng dịch vụ động và khung VietQR tùy chọn.",
    owner: "quote",
    staticFile: "quote_template.docx",
    required: ["quote_no", "quote_date", "client_name", "items", "total_amount"],
    sections: ["items"],
    vars: [
      ...Object.entries({
        quote_title: "Tiêu đề báo giá", quote_no: "Số báo giá", quote_date: "Ngày lập",
        quote_day: "Ngày", quote_month: "Tháng", quote_year: "Năm",
        client_name: "Tên khách hàng", client_tax_code: "Mã số thuế", client_address: "Địa chỉ khách hàng",
        contact_name: "Người liên hệ", contact_phone: "Điện thoại liên hệ", contact_email: "Email liên hệ", contact_info: "Thông tin liên hệ",
        sales_rep_name: "Nhân viên phụ trách", sales_rep_email: "Email nhân viên", sales_rep_phone: "Điện thoại nhân viên",
        issuer_name: "Tên đơn vị phát hành", issuer_details: "Thông tin đơn vị phát hành", issuer_signer: "Đại diện đơn vị phát hành",
        company_name: "Tên công ty phát hành", company_tax_code: "MST công ty", company_address: "Địa chỉ công ty",
        company_phone: "Điện thoại công ty", company_email: "Email công ty",
        subtotal_amount: "Cộng tiền sau chiết khấu", discount_label: "Nhãn chiết khấu",
        vat_percent: "Thuế suất VAT dạng số", vat_rate: "Thuế suất VAT kèm %", vat_amount: "Tiền VAT",
        total_amount: "Tổng thanh toán", total_amount_in_words: "Số tiền bằng chữ", payment_terms_desc: "Điều khoản thanh toán",
        bank_account_holder: "Chủ tài khoản", bank_account_number: "Số tài khoản", bank_name: "Ngân hàng",
        bank_branch: "Chi nhánh", transfer_content: "Nội dung chuyển khoản", transfer_instructions: "Hướng dẫn chuyển khoản",
        qr_sentinel: "Vị trí chèn ảnh VietQR",
      }).map(([name, label]) => ({ name, label })),
      ...Object.entries({
        stt: "Số thứ tự", index: "Số thứ tự", name: "Tên dịch vụ", unit: "Đơn vị",
        quantity: "Số lượng", price: "Đơn giá", amount: "Thành tiền", note: "Ghi chú",
      }).map(([name, label]) => ({ name, label, loop: "items" })),
    ],
  },
  {
    key: "company",
    label: "Hợp đồng dịch vụ",
    desc: "Mẫu hợp đồng dùng chung cho doanh nghiệp và hộ kinh doanh.",
    owner: "contract",
    staticFile: "contract.docx",
    required: ["contract_number", "party_a_name", "party_a_tax_code", "grand_total", "services"],
    sections: CUSTOMER_SECTIONS,
    vars: CUSTOMER_ALL_VARS,
  },
  {
    key: "oneoff",
    label: "Hợp đồng dịch vụ vụ việc một lần",
    desc: "Mẫu cho dịch vụ trọn gói theo phạm vi, hạn bàn giao và nghiệm thu.",
    owner: "contract",
    staticFile: "contract_oneoff.docx",
    required: ["contract_number", "party_a_name", "party_a_tax_code", "grand_total", "services", "service_deadline"],
    sections: CUSTOMER_SECTIONS,
    vars: [...CUSTOMER_ALL_VARS,
      { name: "applicable_period", label: "Niên độ tài chính" },
      { name: "applicable_period", label: "Niên độ của dòng dịch vụ", loop: "services" },
      { name: "service_deadline", label: "Hạn bàn giao" },
    ],
  },
  {
    key: "addendum",
    label: "Phụ lục hợp đồng",
    desc: "Mẫu chung cho điều chỉnh bảng phí và bổ sung dịch vụ, gồm lao động và BHXH.",
    owner: "contract",
    staticFile: "contract_addendum.docx",
    required: ["contract_number", "party_a_name", "ref_contract_number"],
    sections: CUSTOMER_SECTIONS,
    vars: CUSTOMER_ALL_VARS,
  },
];

export const templateByKey = (key: string): TemplateDef | undefined => TEMPLATES.find((t) => t.key === (key === "hkd" ? "company" : key === "addendum_hr" ? "addendum" : key));

export const templatesForOwner = (owner: TemplateOwner): TemplateDef[] => TEMPLATES.filter((t) => t.owner === owner);

export function allowedTags(def: TemplateDef): Set<string> {
  return new Set([...def.vars.map((v) => v.name), ...def.sections]);
}
