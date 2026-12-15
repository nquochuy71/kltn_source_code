/** Labels/targets shared by the rendered UI and assistant guidance.
 * Metadata never authorizes or executes an action. */
export const APP_UI = {
  knowledgeAdd: { label: "Thêm tài liệu" },
  knowledgeList: { label: "Danh sách tài liệu" },
  knowledgeFile: { label: "Tệp tài liệu" },
  knowledgeSave: { label: "Lưu" },
  contractCreate: { label: "Tạo hợp đồng", href: "/contracts/new" },
  invoiceCreate: { label: "Thêm hóa đơn", href: "/finance/invoices/new" },
  invoiceConfirm: { label: "Xác nhận" },
  paymentRegister: { label: "Ghi nhận thanh toán" },
  financePeriod: { label: "Kỳ xem" },
  attendancePeriod: { label: "Kỳ công" },
} as const;

export const FINANCE_TABS = [
  { id: "invoices", label: "Hóa đơn phải thu" },
  { id: "ledger", label: "Sổ nhật ký thu tiền" },
  { id: "bank-transfers", label: "Chuyển khoản SePay" },
] as const;

export type FinanceTabId = typeof FINANCE_TABS[number]["id"];
