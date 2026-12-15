import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/(dashboard)/finance/components/MisaInvoicePanel", () => ({ MisaInvoicePanel: () => null }));

const mocks = vi.hoisted(() => ({ push: vi.fn(), arrayCalls: 0, rows: [] as unknown[], elements: [] as Array<{ type: unknown; props: Record<string, unknown> }> }));
vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return { ...react, useTransition: () => [false, vi.fn()], useState: (initial: unknown) => {
    if (Array.isArray(initial) && mocks.arrayCalls++ === 0) return react.useState(mocks.rows);
    return react.useState(initial);
  } };
});
vi.mock("react/jsx-dev-runtime", async (importOriginal) => {
  const runtime = await importOriginal<{ jsxDEV: (...args: unknown[]) => ReactElement }>();
  return { ...runtime, jsxDEV: (...args: unknown[]) => {
    mocks.elements.push({ type: args[0], props: args[1] as Record<string, unknown> });
    return runtime.jsxDEV(...args);
  } };
});
vi.mock("@/modules/finance/actions", () => ({ getInvoicesAction: vi.fn(), recordPaymentAction: vi.fn(), generateInvoicesAction: vi.fn(), getCustomersListAction: vi.fn(), getCustomerUnpaidInvoicesAction: vi.fn() }));
vi.mock("@/modules/finance/invoice-workflow-actions", () => ({ confirmInvoiceAction: vi.fn(), resetInvoiceToDraftAction: vi.fn() }));
vi.mock("@/modules/finance/invoice-workspace-actions", () => ({ getInvoiceWorkspaceAction: vi.fn(), saveWorkspaceDraftAction: vi.fn(), getInvoicePricingOptionsAction: vi.fn() }));
vi.mock("@/modules/finance/bank-transfer-actions", () => ({ createInvoicePaymentRequestAction: vi.fn(), getInvoiceTransferStatusAction: vi.fn(), getBankTransferSetupAction: vi.fn(), getBankTransfersAction: vi.fn(), reconcileBankTransferAction: vi.fn() }));
vi.mock("@/app/(dashboard)/finance/components/InvoiceReminderModal", () => ({ InvoiceReminderModal: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: mocks.push }) }));
vi.mock("@/components/common/ConfirmProvider", () => ({ useConfirm: () => vi.fn() }));

import { InvoiceTab } from "@/app/(dashboard)/finance/components/InvoiceTab";
import { InvoiceWorkspace } from "@/app/(dashboard)/finance/components/InvoiceWorkspace";
import { DateField } from "@/components/ui/date-field";
import { initialInvoiceFields, type InvoiceWorkspaceData } from "../invoice-workspace";
import { invoiceBusinessDate } from "../invoice-workflow";
import { buildInvoiceDataSnapshot } from "../invoice-data";
import { APP_UI } from "@/lib/app-ui";

const data: InvoiceWorkspaceData = { invoice: null, company: null, customers: [], actor: { id: "u", name: "Người lập thử", email: "test@example.invalid" }, creator: { id: "u", name: "Người lập thử", email: "test@example.invalid" }, canWrite: true, canPay: true, today: "2026-10-08" };

describe("invoice workspace instead of a create modal", () => {
  beforeEach(() => { mocks.push.mockClear(); mocks.arrayCalls = 0; mocks.rows = []; mocks.elements.length = 0; });
  it("opens a dedicated new draft page with the selected report period", () => {
    const html = renderToStaticMarkup(createElement(InvoiceTab, { period: "2026-09" }));
    expect(html).toContain('href="/finance/invoices/new?period=2026-09"');
    expect(html).not.toContain("CreateInvoiceModal");
  });
  it("starts unsaved and draft, with today's editable issue date rather than the report month", () => {
    const html = renderToStaticMarkup(createElement(InvoiceWorkspace, { data, initialPeriod: "2026-09" }));
    const dates = mocks.elements.filter(({ type }) => type === DateField);
    expect(dates[0].props.value).toBe("2026-10-08");
    expect(dates[0].props.onChange).toBeTypeOf("function");
    expect(dates[0].props.disabled).toBe(false);
    expect(html).toContain('value="08/10/2026"');
    expect(html).toContain("Bản nháp mới · Chưa lưu");
    expect(html).toContain("Xác nhận");
    expect(html).not.toMatch(/<button[^>]*>.*Xem trước/);
    expect(html).not.toContain("Bản xem trước hóa đơn PDF");
    expect(html).not.toContain("Hóa đơn khách hàng</button>");
    expect(html).toContain("Đơn giá chưa thuế");
    expect(html).not.toContain('id="invoice-paymentMethod"');
    expect(html).toContain('role="tablist"');
    expect(html).toContain("Người lập thử");
    expect(html).not.toContain("Ghi nhận thanh toán");
    expect(html).not.toContain("QR chuyển khoản");
  });
  it("uses Vietnam's date after midnight and computes the default due date across months", () => {
    const today = invoiceBusinessDate(new Date("2026-10-31T18:00:00Z"));
    expect(today).toBe("2026-11-01");
    const fields = initialInvoiceFields({ ...data, today }, "test", "2026-09");
    expect(fields.issueDate).toBe("2026-11-01");
    expect(fields.dueDate).toBe("2026-11-16");
    expect(fields.period).toBe("2026-09");
  });
  it("links existing drafts to their page without offering payment or a separate VAT action", () => {
    mocks.rows = [{ id: "i", status: "DRAFT", amount: 5_500_000, paidAmount: 0, customerId: "c", customer: { name: "Demo" }, issueDate: new Date(), period: "2026-10" }];
    const html = renderToStaticMarkup(createElement(InvoiceTab, { period: "2026-10" }));
    expect(html).toContain('href="/finance/invoices/i"');
    expect(html).toContain("Kiểm tra / Xác nhận");
    expect(html).not.toContain("Tạo VAT demo");
    expect(html).not.toContain(">Mở hóa đơn nháp<");
    expect(html).toContain('tabindex="0"');
    expect(html).not.toMatch(/<button[^>]*>\s*Thanh toán\s*<\/button>/);
  });
  it("opens a row by click/keyboard without hijacking its customer links or action buttons", () => {
    mocks.rows = [{ id: "row-test", status: "POSTED", amount: 1000, paidAmount: 1000, customerId: "c", customer: { name: "Demo" }, issueDate: new Date(), period: "2026-10" }];
    renderToStaticMarkup(createElement(InvoiceTab, { period: "2026-10" }));
    const row = mocks.elements.find(({ type, props }) => type === "tr" && props.tabIndex === 0)!.props;
    vi.stubGlobal("window", { getSelection: () => ({ toString: () => "" }) });
    try {
      const onClick = row.onClick as (event: unknown) => void;
      onClick({ target: { closest: () => null } });
      expect(mocks.push).toHaveBeenCalledWith("/finance/invoices/row-test");
      mocks.push.mockClear();
      onClick({ target: { closest: () => ({ tagName: "BUTTON" }) } });
      expect(mocks.push).not.toHaveBeenCalled();
      const target = {};
      (row.onKeyDown as (event: unknown) => void)({ key: "Enter", target, currentTarget: target, preventDefault: vi.fn() });
      expect(mocks.push).toHaveBeenCalledWith("/finance/invoices/row-test");
    } finally { vi.unstubAllGlobals(); }
  });
  it.each(["POSTED", "PARTIAL", "OVERDUE", "PAID"] as const)("does not offer list payment for %s, while preserving reminder and detail navigation", (status) => {
    mocks.rows = [{
      id: "payment-entry-test", status: "POSTED", number: "INV-TEST-001", amount: 7_700_000,
      dueDate: status === "OVERDUE" ? new Date("2020-01-01") : new Date("2099-01-01"),
      paidAmount: status === "PAID" ? 7_700_000 : status === "PARTIAL" ? 2_000_000 : 0,
      customerId: "c", customer: { name: "Demo" }, issueDate: new Date("2026-10-11"), period: "2026-10",
    }];
    const html = renderToStaticMarkup(createElement(InvoiceTab, { period: "2026-10" }));
    const buttons = mocks.elements.filter(({ type }) => type === "button");
    expect(buttons.some(({ props }) => props.children === "Thanh toán")).toBe(false);
    expect(html).not.toMatch(/<button[^>]*>\s*Thanh toán\s*<\/button>/);
    expect(html.includes("Nhắc phí")).toBe(status !== "PAID");
    expect(html).not.toContain("Hoàn thành");
    expect(html).toMatch(/<th[^>]*>Thanh toán<\/th>/);
    expect(html).toMatch(/<th[^>]*>Trạng thái<\/th>/);
    expect(html).not.toMatch(/<th[^>]*>Phân loại<\/th>/);
    expect(html).toContain("Đã vào sổ");
    const row = mocks.elements.find(({ type, props }) => type === "tr" && props.tabIndex === 0)!.props;
    const target = {};
    (row.onKeyDown as (event: unknown) => void)({ key: "Enter", target, currentTarget: target, preventDefault: vi.fn() });
    expect(mocks.push).toHaveBeenCalledWith("/finance/invoices/payment-entry-test");
  });
  it.each(["PAID", "POSTED"] as const)("renders a compact, read-only %s invoice with reset only when unpaid", (status) => {
    const snapshot = buildInvoiceDataSnapshot({ invoiceId: "i", sellerName: "Bên bán thử", sellerTaxCode: "0300000000", sellerAddress: "Địa chỉ thử", sellerPhone: "", sellerBankAccount: "", buyerAddress: "Địa chỉ lúc xuất", description: "Dịch vụ", issueDate: "2026-10-10", paymentMethod: "CK" }, { number: "INV-2026-000001", amount: 5_500_000n, vatPercent: 10, period: "2026-10", customer: { name: "Tên khách lúc xuất", taxCode: "0310000000" } });
    const customer = { id: "c", name: "Tên khách đã đổi", taxCode: "0320000000", address: "Địa chỉ đã đổi" };
    const posted: InvoiceWorkspaceData = { ...data, customers: [customer], invoice: {
      id: "i", customerId: "c", contractId: null, createdAt: "2026-10-10T00:00:00.000Z", number: "INV-2026-000001", status: "POSTED", amount: "5500000", paidAmount: status === "PAID" ? "5500000" : "0", issueDate: "2026-10-10", dueDate: "2026-10-25", period: "2026-10", vatPercent: 10, isOpening: false, currency: "VND", note: null, referenceCode: null, customer, vatDemo: { id: "doc", number: "INV-2026-000001", snapshot, createdById: "u" },
    } };
    const html = renderToStaticMarkup(createElement(InvoiceWorkspace, { data: posted }));
    expect(html).toContain("Đã vào sổ");
    expect(html).toContain(status === "PAID" ? "Đã thanh toán" : "Chưa thanh toán");
    expect(html).toContain("Tên khách lúc xuất");
    expect(html).not.toContain("Tên khách đã đổi");
    expect(html).not.toContain("Lưu nháp");
    expect(mocks.elements.some(({ type, props }) => type === "button" && props.children === APP_UI.paymentRegister.label)).toBe(status !== "PAID");
    expect(html).not.toContain("QR chuyển khoản");
    expect(html.includes("Đặt lại thành nháp")).toBe(status !== "PAID");
    expect(html).toContain('aria-label="Chi tiết dịch vụ hóa đơn"');
    expect(html).toContain('id="invoice-taxInvoiceDate"');
    expect(html).not.toContain('<select');
    expect(html).toContain("10/10/2026");
    const dates = mocks.elements.filter(({ type }) => type === DateField);
    expect(dates).toHaveLength(1);
    expect(dates[0].props.id).toBe("invoice-taxInvoiceDate");
    expect(html).not.toContain("Lưu bản in");
    expect(html).not.toContain("Bản xem trước hóa đơn PDF");
  });
});
