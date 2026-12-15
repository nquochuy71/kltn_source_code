// ─── Permission Registry (Bảng đăng ký danh sách quyền hệ thống) ────────────
// HƯỚNG MỞ CHO TƯƠNG LAI:
// Khi hệ thống phát triển thêm chức năng/module mới (ví dụ: Kho bãi, Ký số...),
// lập trình viên CHỈ CẦN thêm key vào file registry này.
// Giao diện Quản lý Phân quyền (/settings/roles) sẽ TỰ ĐỘNG nạp và hiển thị
// checkbox cho Admin gán quyền cho bất kỳ Vai trò tùy biến nào mà KHÔNG CẦN
// chạy migration hay sửa database schema.

export type PermissionDefinition = {
  key: string;
  label: string;
  module: string;
  moduleCode: string;
  description: string;
};

export const PERMISSION_MODULES = [
  { code: "services", label: "Danh mục & vận hành dịch vụ" },
  { code: "sales", label: "Phân hệ Bán hàng (Sales)" },
  { code: "crm", label: "Phân hệ Khách hàng (CRM)" },
  { code: "contracts", label: "Phân hệ Hợp đồng & Phụ lục" },
  { code: "tasks", label: "Phân hệ Vận hành & Công việc (SOP)" },
  { code: "finance", label: "Phân hệ Tài chính & Công nợ" },
  { code: "hr", label: "Phân hệ Nhân sự & Chấm công" },
  { code: "ai", label: "Phân hệ Trợ lý AI" },
  { code: "admin", label: "Phân hệ Quản trị (Admin)" },
  { code: "settings", label: "Cấu hình Hệ thống & Quản trị" },
];

export const PERMISSIONS_REGISTRY: PermissionDefinition[] = [
  { key: "sales.view_all", label: "Xem toàn bộ cơ hội", module: "sales", moduleCode: "sales", description: "Xem toàn bộ cơ hội; vẫn tuân thủ phạm vi dữ liệu và quyền thao tác" },
  { key: "sales.assign", label: "Phân bổ cơ hội", module: "sales", moduleCode: "sales", description: "Phân bổ cơ hội; vẫn tuân thủ phạm vi dữ liệu và quyền thao tác" },
  { key: "sales.convert", label: "Chuyển đổi cơ hội", module: "sales", moduleCode: "sales", description: "Chuyển đổi cơ hội; vẫn tuân thủ phạm vi dữ liệu và quyền thao tác" },
  { key: "crm.assign", label: "Điều chuyển nhân sự khách hàng", module: "crm", moduleCode: "crm", description: "Điều chuyển nhân sự khách hàng; vẫn tuân thủ phạm vi dữ liệu và quyền thao tác" },
  { key: "crm.onboarding.verify", label: "Thẩm định hồ sơ Onboarding", module: "crm", moduleCode: "crm", description: "Thẩm định hồ sơ Onboarding; vẫn tuân thủ phạm vi dữ liệu và quyền thao tác" },
  { key: "crm.export", label: "Xuất danh sách khách hàng", module: "crm", moduleCode: "crm", description: "Xuất danh sách khách hàng; vẫn tuân thủ phạm vi dữ liệu và quyền thao tác" },
  { key: "crm.import", label: "Nhập khách hàng từ Excel", module: "crm", moduleCode: "crm", description: "Nhập khách hàng từ Excel; vẫn tuân thủ phạm vi dữ liệu và quyền thao tác" },
  { key: "contracts.activate", label: "Kích hoạt hợp đồng", module: "contracts", moduleCode: "contracts", description: "Kích hoạt hợp đồng; vẫn tuân thủ phạm vi dữ liệu và quyền thao tác" },
  { key: "contracts.terminate", label: "Thanh lý hợp đồng", module: "contracts", moduleCode: "contracts", description: "Thanh lý hợp đồng; vẫn tuân thủ phạm vi dữ liệu và quyền thao tác" },
  { key: "tasks.view_all", label: "Xem toàn bộ công việc", module: "tasks", moduleCode: "tasks", description: "Xem toàn bộ công việc; vẫn tuân thủ phạm vi dữ liệu và quyền thao tác" },
  { key: "tasks.delete", label: "Xóa công việc", module: "tasks", moduleCode: "tasks", description: "Xóa công việc; vẫn tuân thủ phạm vi dữ liệu và quyền thao tác" },
  { key: "services.sync", label: "Đồng bộ dịch vụ vận hành", module: "services", moduleCode: "services", description: "Đồng bộ dịch vụ vận hành; vẫn tuân thủ phạm vi dữ liệu và quyền thao tác" },

  // ── 1. Bán hàng (Sales) ──
  { key: "sales.view", label: "Xem cơ hội bán hàng", module: "Bán hàng", moduleCode: "sales", description: "Xem danh sách và bảng Kanban cơ hội bán hàng (Sales Lead)" },
  { key: "sales.create", label: "Tạo cơ hội mới", module: "Bán hàng", moduleCode: "sales", description: "Tiếp nhận và tạo mới cơ hội kinh doanh" },
  { key: "sales.edit", label: "Chỉnh sửa cơ hội", module: "Bán hàng", moduleCode: "sales", description: "Cập nhật tiến độ, thông tin liên hệ của Lead" },
  { key: "sales.delete", label: "Hủy / Xóa cơ hội", module: "Bán hàng", moduleCode: "sales", description: "Xóa mềm cơ hội khỏi danh sách bán hàng" },
  { key: "sales.quote", label: "Lập & Xuất báo giá", module: "Bán hàng", moduleCode: "sales", description: "Sử dụng Quote Builder để lập và gửi báo giá .docx/email" },
  { key: "services.manage", label: "Cấu hình Kinh doanh & Dịch vụ", module: "Dịch vụ", moduleCode: "services", description: "Quản lý danh mục dịch vụ và các tham số nghiệp vụ kinh doanh" },

  // ── 2. CRM & Khách hàng ──
  { key: "crm.view", label: "Xem hồ sơ khách hàng", module: "CRM", moduleCode: "crm", description: "Xem thông tin chi tiết và lịch sử làm việc với khách hàng" },
  { key: "crm.view_all", label: "Xem toàn bộ khách hàng", module: "CRM", moduleCode: "crm", description: "Xem toàn bộ khách hàng trên toàn hệ thống không giới hạn theo tuyến quản lý" },
  { key: "crm.create", label: "Tạo mới khách hàng", module: "CRM", moduleCode: "crm", description: "Thêm mới đối tác/doanh nghiệp khách hàng" },
  { key: "crm.edit", label: "Chỉnh sửa khách hàng", module: "CRM", moduleCode: "crm", description: "Cập nhật thông tin pháp lý, mã số thuế, đại diện" },
  { key: "crm.credentials", label: "Xem Két mật khẩu Thuế/BHXH", module: "CRM", moduleCode: "crm", description: "Giải mã và xem mật khẩu cổng Thuế/BHXH (Có ghi Audit Log)" },

  // ── 3. Hợp đồng & Phụ lục ──
  { key: "contracts.view", label: "Xem danh sách hợp đồng", module: "Hợp đồng", moduleCode: "contracts", description: "Tra cứu danh sách hợp đồng và phụ lục dịch vụ" },
  { key: "contracts.create", label: "Soạn thảo hợp đồng mới", module: "Hợp đồng", moduleCode: "contracts", description: "Khởi tạo bản thảo hợp đồng hoặc phụ lục tăng/giảm phí" },
  { key: "contracts.edit", label: "Sửa hợp đồng", module: "Hợp đồng", moduleCode: "contracts", description: "Chỉnh sửa điều khoản, danh mục dịch vụ trong hợp đồng" },
  { key: "contracts.delete", label: "Xóa hợp đồng / phụ lục", module: "Hợp đồng", moduleCode: "contracts", description: "Xóa bản ghi hợp đồng hoặc phụ lục dịch vụ" },
  { key: "contracts.docx", label: "Xuất file Word (.docx)", module: "Hợp đồng", moduleCode: "contracts", description: "Tự động điền dữ liệu và kết xuất file Word hợp đồng mẫu" },

  // ── 4. Vận hành & Công việc (SOP) ──
  { key: "tasks.view", label: "Xem trang Công việc / Việc của tôi", module: "Công việc", moduleCode: "tasks", description: "Xem danh sách tác vụ, tiến độ các giai đoạn" },
  { key: "tasks.create", label: "Tạo việc mới", module: "Công việc", moduleCode: "tasks", description: "Tạo việc phát sinh thủ công hoặc sinh hàng loạt" },
  { key: "tasks.edit", label: "Cập nhật tiến độ & Checklist", module: "Công việc", moduleCode: "tasks", description: "Tích checklist, đính kèm file, thay đổi trạng thái việc" },
  { key: "tasks.assign", label: "Phân công người thực hiện", module: "Công việc", moduleCode: "tasks", description: "Gán quản lý, chuyên viên chính và người hỗ trợ" },
  { key: "tasks.review", label: "Duyệt công việc (QC)", module: "Công việc", moduleCode: "tasks", description: "Phê duyệt hoặc yêu cầu làm lại (revert) tác vụ" },
  { key: "tasks.stuck", label: "Xử lý vướng mắc (Escalation)", module: "Công việc", moduleCode: "tasks", description: "Giải quyết điểm nghẽn báo cáo từ cấp dưới" },
  { key: "tasks.unlock_gate", label: "Mở khóa kỳ vận hành khẩn cấp", module: "Công việc", moduleCode: "tasks", description: "Mở khóa sửa đổi dữ liệu kỳ đã chốt (Quyền CEO)" },
  { key: "tasks.configure", label: "Cấu hình Vận hành & SOP", module: "Công việc", moduleCode: "tasks", description: "Quản lý danh mục, giai đoạn, đầu việc chuẩn và cửa khóa SOP" },

  // ── 5. Tài chính & Công nợ ──
  { key: "finance.view", label: "Xem tổng quan tài chính & nợ", module: "Tài chính", moduleCode: "finance", description: "Theo dõi chỉ số dòng tiền và sổ công nợ phải thu" },
  { key: "finance.invoice", label: "Tạo & Quản lý hóa đơn", module: "Tài chính", moduleCode: "finance", description: "Lập hóa đơn dịch vụ định kỳ hoặc theo đợt" },
  { key: "finance.payment", label: "Ghi sổ thu tiền (Payment Ledger)", module: "Tài chính", moduleCode: "finance", description: "Ghi nhận bút toán thực thu tiền về tài khoản" },
  { key: "finance.dunning", label: "Cấu hình nhắc nợ leo thang", module: "Tài chính", moduleCode: "finance", description: "Thiết lập các mốc quá hạn và quy trình nhắc nợ" },

  // ── 6. Nhân sự & Chấm công ──
  { key: "hr.view", label: "Xem hồ sơ nhân sự & Sơ đồ tổ chức", module: "Nhân sự", moduleCode: "hr", description: "Tra cứu danh sách nhân viên và sơ đồ phòng ban" },
  { key: "hr.attendance", label: "Chấm công GPS & Duyệt Remote", module: "Nhân sự", moduleCode: "hr", description: "Xem dữ liệu chấm công vị trí và duyệt đơn làm từ xa" },
  { key: "hr.leave.approve", label: "Phê duyệt đơn nghỉ phép", module: "Nhân sự", moduleCode: "hr", description: "Phê duyệt đơn xin nghỉ phép trong phạm vi cây quản lý được giao" },
  { key: "hr.leave.allocate", label: "Quản lý cấp phép", module: "Nghỉ phép", moduleCode: "hr", description: "Cấp phép cho nhân viên và duyệt khoản cấp" },
  { key: "hr.configure", label: "Cấu hình Nhân sự & Chấm công", module: "Nhân sự", moduleCode: "hr", description: "Quản lý cơ cấu tổ chức và các quy tắc chấm công" },

  // ── 7. Trợ lý AI ──
  { key: "ai.chat", label: "Hỏi đáp Trợ lý AI", module: "Trợ lý AI", moduleCode: "ai", description: "Tra cứu văn bản, nhờ AI soạn thảo thông báo" },
  { key: "ai.sales", label: "AI tra cứu Bán hàng", module: "Trợ lý AI", moduleCode: "ai", description: "Cho phép Trợ lý AI tra cứu dữ liệu cơ hội và báo giá trong phạm vi Bán hàng" },
  { key: "ai.crm", label: "AI tra cứu Khách hàng", module: "Trợ lý AI", moduleCode: "ai", description: "Cho phép Trợ lý AI tra cứu hồ sơ khách hàng trong phạm vi CRM" },
  { key: "ai.contracts", label: "AI tra cứu Hợp đồng", module: "Trợ lý AI", moduleCode: "ai", description: "Cho phép Trợ lý AI tra cứu hợp đồng và phụ lục được phân quyền" },
  { key: "ai.tasks", label: "AI tra cứu Công việc", module: "Trợ lý AI", moduleCode: "ai", description: "Cho phép Trợ lý AI tra cứu công việc và quy trình SOP trong phạm vi được giao" },
  { key: "ai.finance", label: "AI tra cứu Tài chính", module: "Trợ lý AI", moduleCode: "ai", description: "Cho phép Trợ lý AI tra cứu công nợ, hóa đơn và thanh toán được phân quyền" },
  { key: "ai.hr", label: "AI tra cứu Nhân sự", module: "Trợ lý AI", moduleCode: "ai", description: "Cho phép Trợ lý AI tra cứu hồ sơ nhân sự và chấm công theo quyền hiện có" },
  { key: "ai.configure", label: "Cấu hình và quản lý tri thức AI", module: "Trợ lý AI", moduleCode: "ai", description: "Quản lý model, API key, nhà cung cấp và đọc/nạp/duyệt toàn bộ kho tri thức; chỉ cấp cho quản trị viên hoặc người biên tập được tin cậy" },



  // ── 8. Quản trị Hệ thống (Admin) ──
  { key: "admin.view", label: "Truy cập Trang Quản trị", module: "Quản trị", moduleCode: "admin", description: "Xem và điều hướng vào khu vực Quản trị hệ thống" },
  { key: "admin.audit.view", label: "Xem nhật ký truy vết", module: "Quản trị", moduleCode: "admin", description: "Tra cứu nhật ký nghiệp vụ và bảo mật toàn hệ thống" },
  { key: "admin.permissions", label: "Quản lý Ngoại lệ Quyền", module: "Quản trị", moduleCode: "admin", description: "Cấu hình ALLOW/DENY cho trường hợp cá biệt theo từng tài khoản" },

  // ── 9. Cấu hình Hệ thống & Quản trị ──
  { key: "settings.view", label: "Truy cập Cấu hình hệ thống", module: "Cấu hình", moduleCode: "settings", description: "Xem các trang cài đặt hệ thống" },
  { key: "settings.theme", label: "Cấu hình Thương hiệu & Màu sắc", module: "Cấu hình", moduleCode: "settings", description: "Thay đổi Logo, tên công ty và bộ màu Pastel" },
  { key: "settings.custom_fields", label: "Quản lý Thuộc tính tùy biến", module: "Cấu hình", moduleCode: "settings", description: "Định nghĩa trường thông tin mở rộng cho các thực thể" },
  { key: "settings.integrations", label: "Quản lý Tích hợp hệ thống", module: "Cấu hình", moduleCode: "settings", description: "Cấu hình OAuth và thông tin xác thực cho các dịch vụ tích hợp bên ngoài" },
  { key: "settings.roles", label: "Quản lý Nhóm quyền", module: "Cấu hình", moduleCode: "settings", description: "Tạo nhóm quyền, cấu hình quyền kế thừa và gán thành viên hàng loạt" },
  { key: "settings.menu", label: "Cấu hình Menu Đa cấp (Hide/Show)", module: "Cấu hình", moduleCode: "settings", description: "Tùy biến hiển thị thanh điều hướng theo Global / Role / User" },
];

/**
 * Trả về danh sách tất cả các permission key mặc định gán cho từng Role hệ thống
 */
export const DEFAULT_ROLE_PERMISSIONS: Record<string, string[]> = {
  CEO: PERMISSIONS_REGISTRY.map((p) => p.key), // CEO có toàn quyền 100%
  MANAGER: [
    "sales.view", "sales.view_all", "sales.create", "sales.edit", "sales.assign", "sales.quote", "sales.convert", "sales.delete",
    "crm.view", "crm.view_all", "crm.create", "crm.edit", "crm.assign", "crm.onboarding.verify", "crm.credentials", "crm.export", "crm.import",
    "contracts.view", "contracts.create", "contracts.edit", "contracts.activate", "contracts.terminate", "contracts.docx", "contracts.delete",
    "tasks.view", "tasks.view_all", "tasks.create", "tasks.edit", "tasks.assign", "tasks.review", "tasks.stuck", "tasks.delete", "services.sync",
    "finance.view", "finance.invoice", "finance.payment", "finance.dunning",
    "hr.view", "hr.attendance", "hr.leave.approve",
    "ai.chat", "ai.sales", "ai.crm", "ai.contracts", "ai.tasks", "ai.finance", "ai.hr",
    "admin.view", "settings.view", "settings.theme", "settings.custom_fields", "settings.menu",
  ],
  ACCOUNTANT: [
    "crm.view", "crm.edit", "crm.credentials",
    "contracts.view", "contracts.docx",
    "tasks.view", "tasks.create", "tasks.edit", "tasks.review",
    "finance.view", "finance.invoice", "finance.payment",
    "hr.view", "hr.attendance",
    "ai.chat", "ai.crm", "ai.contracts", "ai.tasks", "ai.finance", "ai.hr"
  ],
  SALES: [
    "sales.view", "sales.create", "sales.edit", "sales.quote", "sales.convert",
    "crm.view", "crm.create", "crm.edit",
    "contracts.view", "contracts.create", "contracts.docx",
    "ai.chat", "ai.sales", "ai.crm", "ai.contracts"
  ],
  FINANCE: [
    "crm.view", "crm.export",
    "contracts.view",
    "finance.view", "finance.invoice", "finance.payment", "finance.dunning",
    "hr.view",
    "ai.chat", "ai.crm", "ai.contracts", "ai.finance"
  ],
  HR: [
    "hr.view", "hr.attendance", "hr.leave.approve", "hr.leave.allocate",
    "ai.chat", "ai.hr"
  ]
};

const SYSTEM_ROLE_CODES = new Set(["CEO", "MANAGER", "ACCOUNTANT", "SALES", "FINANCE", "HR"]);
const LEGACY_LEAVE_APPROVER_ROLES = new Set(["CEO", "MANAGER", "HR"]);

/**
 * Chuẩn hóa permission đã lưu để các DB cũ dùng `hr.leave` tiếp tục hoạt động
 * sau khi tách trang tự phục vụ và trang phê duyệt.
 */
export function normalizeStoredRolePermissions(roleCode: string, permissionKeys: string[]): string[] {
  const validKeys = new Set(PERMISSIONS_REGISTRY.map((permission) => permission.key));
  const normalized = new Set(permissionKeys.map((permission) => permission === "sales.configure" ? "services.manage" : permission).filter((permission) => validKeys.has(permission)));
  const canMigrateLegacyLeavePermission =
    permissionKeys.includes("hr.leave") &&
    (LEGACY_LEAVE_APPROVER_ROLES.has(roleCode) || !SYSTEM_ROLE_CODES.has(roleCode));

  if (canMigrateLegacyLeavePermission) normalized.add("hr.leave.approve");
  return Array.from(normalized);
}
