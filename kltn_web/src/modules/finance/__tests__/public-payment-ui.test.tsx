import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ record: vi.fn(), channel: "", elements: [] as Array<{ type: unknown; props: Record<string, unknown> }> }));
vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return { ...react, useState: (initial: unknown) => react.useState(initial === "" ? mocks.channel : initial) };
});
vi.mock("@/modules/finance/actions", () => ({ recordPaymentAction: mocks.record, getCustomerUnpaidInvoicesAction: vi.fn() }));
vi.mock("react/jsx-dev-runtime", async (importOriginal) => {
  const runtime = await importOriginal<{ jsxDEV: (...args: unknown[]) => React.ReactElement }>();
  return { ...runtime, jsxDEV: (...args: unknown[]) => {
    mocks.elements.push({ type: args[0], props: args[1] as Record<string, unknown> });
    return runtime.jsxDEV(...args);
  } };
});
vi.mock("@radix-ui/react-dialog", async () => {
  const { createElement, Fragment } = await import("react");
  const container = ({ children }: { children?: React.ReactNode }) => createElement(Fragment, null, children);
  return { Root: container, Portal: container, Overlay: () => null, Content: container,
    Title: container, Description: container, Close: container };
});
import { PublicInvoicePayment } from "../components/PublicInvoicePayment";
import { RecordPaymentModal } from "@/app/(dashboard)/finance/components/RecordPaymentModal";
import type { PublicInvoicePaymentData } from "../public-payment-types";

const initial: PublicInvoicePaymentData = {
  state: "READY", environment: "TEST", invoiceNumber: "INV-TEST", customerName: "Demo",
  dueDate: "2026-10-26T00:00:00Z", amount: "7000000", paidAmount: "2000000", remaining: "5000000",
  checkedAt: "2026-10-15T00:00:00Z", qrUnavailable: null,
  qr: { url: "https://vietqr.app/img?amount=5000000", bankName: "MBBank", accountNumber: "TEST123456", holderName: "TEST ONLY", code: "KL0123456789ABCDEF" },
};
beforeEach(() => { vi.resetAllMocks(); mocks.channel = ""; mocks.elements.length = 0; vi.stubGlobal("React", React); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("customer-facing payment page", () => {
  it("renders the live 5m QR, test warning and refresh without internal navigation", () => {
    const html = renderToStaticMarkup(React.createElement(PublicInvoicePayment, { token: "test-token", initialData: initial }));
    expect(html).toContain("amount=5000000");
    expect(html).toContain("Không chuyển tiền thật");
    expect(html).toContain("Cập nhật công nợ");
    expect(html).toContain('referrerPolicy="no-referrer"');
    expect(html).not.toContain('href="/finance'); expect(html).not.toContain("Ghi nhận thanh toán");
  });
  it("a fully paid invoice has no QR or receiving bank details", () => {
    const html = renderToStaticMarkup(React.createElement(PublicInvoicePayment, { token: "test-token", initialData: { ...initial, state: "PAID", paidAmount: "7000000", remaining: "0", qr: null } }));
    expect(html).toContain("Đã thanh toán");
    expect(html).not.toContain("<img"); expect(html).not.toContain("TEST123456");
  });
});

describe("method belongs to the receipt modal", () => {
  it.each([true, false])("records only confirmed cash receipts (invoice selected=%s)", async (withInvoice) => {
    mocks.channel = "CASH";
    const invoice = withInvoice ? { id: "i", customerId: "c", number: "INV-TEST", period: "2026-10", amount: 7_000_000, paidAmount: 2_000_000 } : null;
    const bank = vi.fn();
    const html = renderToStaticMarkup(React.createElement(RecordPaymentModal, { isOpen: true, invoice, customers: [{ id: "c", name: "Demo", taxCode: "0310000000" }], onSuccess: vi.fn(), onClose: vi.fn(), onBankTransfer: bank }));
    expect(html).toContain('name="paymentChannel" required=""');
    expect(html).toContain('value="CASH"'); expect(html).toContain('value="BANK_TRANSFER"');
    expect(html).not.toContain('name="kind"'); expect(html).not.toContain('value="TM/CK"');
    const values: Record<string, string> = { amount: "5000000", period: "2026-10", paymentChannel: "CASH", note: "Synthetic test" };
    vi.stubGlobal("FormData", class { get(key: string) { return values[key]; } });
    mocks.record.mockResolvedValue({ success: true, message: "Đã ghi nhận" });
    const form = mocks.elements.find(({ type }) => type === "form")!.props;
    await (form.onSubmit as (event: unknown) => Promise<void>)({ preventDefault: vi.fn(), currentTarget: {} });
    expect(mocks.record).toHaveBeenCalledWith(expect.objectContaining({ paymentChannel: "CASH", kind: withInvoice ? "PAYMENT" : "PREPAID", invoiceId: withInvoice ? "i" : undefined }));
    expect(bank).not.toHaveBeenCalled();
  });
  it("bank selection opens QR instead of recording any receipt or using manual receipt dates", async () => {
    mocks.channel = "BANK_TRANSFER";
    const bank = vi.fn(); const success = vi.fn();
    const invoice = { id: "i", customerId: "c", number: "INV-TEST", period: "2026-10", amount: 7_000_000, paidAmount: 2_000_000 };
    const html = renderToStaticMarkup(React.createElement(RecordPaymentModal, { isOpen: true, invoice, customers: [], onSuccess: success, onClose: vi.fn(), onBankTransfer: bank }));
    expect(html).toContain("Bấm Thanh toán để mở QR");
    expect(html).toContain("readOnly");
    expect(html).not.toContain('name="period"'); expect(html).not.toContain('name="note"');
    vi.stubGlobal("FormData", class { get(key: string) { return key === "paymentChannel" ? "BANK_TRANSFER" : null; } });
    const form = mocks.elements.find(({ type }) => type === "form")!.props;
    await (form.onSubmit as (event: unknown) => Promise<void>)({ preventDefault: vi.fn(), currentTarget: {} });
    expect(bank).toHaveBeenCalledExactlyOnceWith("i");
    expect(mocks.record).not.toHaveBeenCalled(); expect(success).not.toHaveBeenCalled();
  });
  it.each(["BANK_TRANSFER", "", "TM/CK"])("does not create a manual receipt for an invalid/unallocated bank request (%s)", async (channel) => {
    mocks.channel = channel;
    const bank = vi.fn();
    renderToStaticMarkup(React.createElement(RecordPaymentModal, { isOpen: true, invoice: null, customers: [], onSuccess: vi.fn(), onClose: vi.fn(), onBankTransfer: bank }));
    vi.stubGlobal("FormData", class { get(key: string) { return key === "paymentChannel" ? channel : null; } });
    const form = mocks.elements.find(({ type }) => type === "form")!.props;
    await (form.onSubmit as (event: unknown) => Promise<void>)({ preventDefault: vi.fn(), currentTarget: {} });
    expect(mocks.record).not.toHaveBeenCalled(); expect(bank).not.toHaveBeenCalled();
  });
});
