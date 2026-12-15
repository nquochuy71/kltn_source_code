import { APP_UI, FINANCE_TABS } from "@/lib/app-ui";
import {
  ALL_MENU_ITEMS, NAVIGATION_MODULES, findActiveMenuItem, resolveVisibleMenuItems,
  type SystemMenuConfig,
} from "@/lib/menu-config";
import type { PolicySubject } from "@/lib/access-policy";

type UserGuide = {
  id: string;
  title: string;
  menuId: string;
  permissions: readonly string[];
  trail?: () => string[];
  /** Verified instructions, with control names/targets from the shared UI. */
  instructions?: () => string;
};

const tab = (id: typeof FINANCE_TABS[number]["id"]) => FINANCE_TABS.find((item) => item.id === id)!.label;

const ACTION_GUIDES: UserGuide[] = [
  {
    id: "knowledge_upload", title: "Nạp / upload / thêm tài liệu cho AI vào Kho tri thức",
    menuId: "assistant-knowledge", permissions: ["ai.configure"],
    trail: () => [APP_UI.knowledgeAdd.label],
    instructions: () => `Tại danh sách, bấm **${APP_UI.knowledgeAdd.label}** (nếu đang biên tập, quay lại **${APP_UI.knowledgeList.label}** trước). Nhập tên, mô tả, chọn tệp ở **${APP_UI.knowledgeFile.label}** hoặc nhập nội dung AI tra cứu, rồi bấm **${APP_UI.knowledgeSave.label}**. Tài liệu dùng chung, không có ngày hết hạn và không cần phê duyệt. AI tự sử dụng sau khi xử lý xong. Với PDF, theo dõi tiến độ từng trang; sửa và lưu nội dung trang nếu hệ thống báo lỗi đọc hoặc chữ chưa rõ.`,
  },
  {
    id: "contract_create", title: "Vào đâu để tạo hợp đồng cho khách hàng",
    menuId: "contracts", permissions: ["contracts.create"],
    trail: () => [APP_UI.contractCreate.label],
    instructions: () => `Bấm [**${APP_UI.contractCreate.label}**](${APP_UI.contractCreate.href}), chọn khách hàng và nhập thông tin hợp đồng/dịch vụ. Đây là hướng dẫn; AI chưa tạo hợp đồng thay bạn.`,
  },
  {
    id: "invoice_select", title: "Hướng dẫn tìm, chọn và mở hóa đơn",
    menuId: "finance", permissions: [],
    trail: () => [tab("invoices")],
    instructions: () => `Chọn tab **${tab("invoices")}**, chọn **${APP_UI.financePeriod.label}**, tìm theo mã hóa đơn, tên khách hàng hoặc MST; có thể lọc trạng thái và loại khách hàng. Bấm vào dòng hóa đơn để mở chi tiết.`,
  },
  {
    id: "invoice_create", title: "Vào đâu để tạo và xác nhận hóa đơn khách hàng",
    menuId: "finance", permissions: ["finance.invoice"],
    trail: () => [tab("invoices"), APP_UI.invoiceCreate.label],
    instructions: () => `Chọn tab **${tab("invoices")}**, bấm [**${APP_UI.invoiceCreate.label}**](${APP_UI.invoiceCreate.href}). Chọn khách hàng, kiểm tra dịch vụ/hợp đồng, kỳ phí, ngày lập và hạn thanh toán. Chỉ bấm **${APP_UI.invoiceConfirm.label}** khi dữ liệu đúng. Xác nhận ghi nhận khoản phải thu nội bộ; chưa phát hành hóa đơn điện tử qua MISA và chưa ghi thu tiền. Ngày lập cần xác định theo nghiệp vụ thực tế, không tự lấy ngày đầu kỳ phí.`,
  },
  {
    id: "payment_register", title: "Hướng dẫn ghi nhận thanh toán và xem sổ thu tiền",
    menuId: "finance", permissions: ["finance.payment"],
    trail: () => [tab("invoices"), APP_UI.paymentRegister.label],
    instructions: () => `Chọn tab **${tab("invoices")}**, tìm và mở đúng hóa đơn, bấm **${APP_UI.paymentRegister.label}** nếu hóa đơn đã vào sổ và còn tiền phải thu. Chọn phương thức và kiểm tra thông tin trước khi xác nhận. Nút phụ thuộc quyền và trạng thái hóa đơn; không phải lúc nào cũng hiện. Xem giao dịch đã ghi nhận tại **${tab("ledger")}** cùng kỳ xem. Chỉ ghi thu khi có căn cứ thanh toán thực tế.`,
  },
  ...FINANCE_TABS.filter((item) => item.id !== "invoices").map((item): UserGuide => ({
    id: `finance_tab:${item.id}`, title: `Mở ${item.label}`, menuId: "finance", permissions: [],
    trail: () => [item.label],
    instructions: () => `Chọn tab **${item.label}**.`,
  })),
  {
    id: "attendance_self", title: "Xem bảng công cá nhân và chọn tháng",
    menuId: "hr-my-timesheet", permissions: [],
    instructions: () => `Chọn tháng tại **${APP_UI.attendancePeriod.label}** để xem bảng công cá nhân. Không truy xuất bảng công của người khác.`,
  },
];

/** All actual menus are discoverable without maintaining a second route list. */
export const USER_GUIDES: readonly UserGuide[] = [
  ...ACTION_GUIDES,
  ...ALL_MENU_ITEMS.map((item): UserGuide => ({
    id: `menu:${item.id}`, title: `Vào đâu để mở ${item.label}`, menuId: item.id, permissions: [],
  })),
];

export function getUserGuide(id: string | null): UserGuide | undefined {
  return USER_GUIDES.find((guide) => guide.id === id);
}

export function getGuidePageContext(subject: PolicySubject, pathname?: string) {
  // Client location is only a hint, never permission or a record-state assertion.
  if (!pathname) return null;
  const allowed = resolveVisibleMenuItems({ id: subject.userId, role: subject.role, permissions: [...subject.permissions] });
  // Resolve the most specific page BEFORE checking access. Otherwise a denied
  // child (knowledge/settings) would fall back to the permitted /assistant root.
  const item = findActiveMenuItem(pathname);
  return item && allowed.some((entry) => entry.id === item.id)
    ? { menuId: item.id, label: item.label, href: item.href } : null;
}

export function renderUserGuide(
  id: string | null,
  subject: PolicySubject,
  config: SystemMenuConfig,
  pathname?: string,
): { answer: string; title: string; reference: string } {
  const guide = getUserGuide(id);
  if (!guide) return {
    answer: "Chưa xác định được hướng dẫn thao tác đã xác nhận cho yêu cầu này. Bạn muốn mở chức năng nào hoặc thực hiện thao tác gì? Tôi chưa thực hiện thay đổi dữ liệu.",
    title: "Hướng dẫn thao tác", reference: "user-guide:unresolved",
  };
  const menu = ALL_MENU_ITEMS.find((item) => item.id === guide.menuId)!;
  const moduleDefinition = NAVIGATION_MODULES.find((item) => item.id === menu.moduleId)!;
  const group = moduleDefinition.groups?.find((item) => item.id === menu.navigationGroupId);
  const path = [moduleDefinition.label, group?.label, menu.label, ...(guide.trail?.() ?? [])]
    .filter((label): label is string => Boolean(label))
    .filter((label, index, items) => index === 0 || label !== items[index - 1]).join(" → ");
  const missingPermission = subject.role !== "CEO" && (
    (menu.requiredPermission && !subject.permissions.has(menu.requiredPermission))
    || (menu.requiredAnyPermissions?.length && !menu.requiredAnyPermissions.some((key) => subject.permissions.has(key)))
    || guide.permissions.some((key) => !subject.permissions.has(key))
  );
  const result = { title: guide.title, reference: `user-guide:${guide.id}` };
  if (missingPermission) return { ...result,
    answer: `Chức năng này thuộc **${path}**, nhưng tài khoản hiện tại chưa có đủ quyền sử dụng thao tác này. Hãy liên hệ quản trị viên nếu công việc cần quyền đó.`,
  };
  const visible = resolveVisibleMenuItems({ id: subject.userId, role: subject.role, permissions: [...subject.permissions] }, config);
  if (!visible.some((item) => item.id === menu.id)) return { ...result,
    answer: `**${menu.label}** đang bị ẩn trong cấu hình menu của tài khoản. Hãy nhờ quản trị viên kiểm tra cấu hình hiển thị; đây không phải kết luận bạn thiếu quyền.`,
  };
  const current = pathname ? findActiveMenuItem(pathname, visible) : undefined;
  // A detail route sharing the prefix is NOT the list/form named by the menu.
  const alreadyThere = current?.id === menu.id && pathname === menu.href.split("?")[0] && !menu.href.includes("?");
  return { ...result,
    answer: `${alreadyThere ? `Theo trang bạn đang mở, bạn đang ở **${menu.label}**.\n\n` : ""}Đường dẫn: **${path}**. Mở [${menu.label}](${menu.href}).${guide.instructions ? `\n\n${guide.instructions()}` : ""}`,
  };
}
