import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InvoiceWorkspaceData } from "../invoice-workspace";
import { APP_UI } from "@/lib/app-ui";

const mocks = vi.hoisted(() => ({
  step: null as "method" | "qr" | null, nullCalls: 0, changeStep: vi.fn(), refresh: vi.fn(),
  elements: [] as Array<{ type: unknown; props: Record<string, unknown> }>,
}));
vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return { ...react, useState: (initial: unknown) => {
    // Seed the workspace's first literal-null state (paymentStep); observe its transition callbacks.
    if (initial === null && mocks.nullCalls++ === 0) return [mocks.step, mocks.changeStep];
    return [typeof initial === "function" ? initial() : initial, vi.fn()];
  } };
});
vi.mock("react/jsx-dev-runtime", async (importOriginal) => {
  const runtime = await importOriginal<{ jsxDEV: (...args: unknown[]) => ReactElement }>();
  return { ...runtime, jsxDEV: (...args: unknown[]) => {
    mocks.elements.push({ type: args[0], props: args[1] as Record<string, unknown> });
    return runtime.jsxDEV(...args);
  } };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("@/components/common/ConfirmProvider", () => ({ useConfirm: () => vi.fn() }));
vi.mock("@/modules/finance/invoice-workflow-actions", () => ({ confirmInvoiceAction: vi.fn(), resetInvoiceToDraftAction: vi.fn() }));
vi.mock("@/modules/finance/invoice-workspace-actions", () => ({ getInvoicePricingOptionsAction: vi.fn(), getInvoiceWorkspaceAction: vi.fn(), saveWorkspaceDraftAction: vi.fn() }));
vi.mock("@/modules/finance/bank-transfer-actions", () => ({ getInvoiceTransferStatusAction: vi.fn() }));
vi.mock("@/app/(dashboard)/finance/components/MisaInvoicePanel", () => ({ MisaInvoicePanel: () => null }));
vi.mock("@/app/(dashboard)/finance/components/RecordPaymentModal", () => ({ RecordPaymentModal: () => null }));
vi.mock("@/app/(dashboard)/finance/components/InvoiceTransferQrModal", () => ({ InvoiceTransferQrModal: () => null }));
import { InvoiceWorkspace } from "@/app/(dashboard)/finance/components/InvoiceWorkspace";
import { RecordPaymentModal } from "@/app/(dashboard)/finance/components/RecordPaymentModal";
import { InvoiceTransferQrModal } from "@/app/(dashboard)/finance/components/InvoiceTransferQrModal";

const customer = { id: "c", name: "Demo", taxCode: "0310000000", address: "Địa chỉ thử nghiệm" };
const data: InvoiceWorkspaceData = {
  invoice: {
    id: "i", customerId: "c", contractId: null, number: "INV-TEST", createdAt: "2026-10-15T00:00:00Z", status: "POSTED",
    amount: "7000000", paidAmount: "0", issueDate: "2026-10-15", dueDate: "2026-10-30", period: "2026-10",
    vatPercent: 10, isOpening: false, currency: "VND", note: null, referenceCode: null, customer, vatDemo: null,
  },
  company: null, customers: [customer], actor: { id: "u", name: "Demo", email: "test@example.invalid" },
  creator: null, canWrite: false, canPay: true, today: "2026-10-15",
};
beforeEach(() => { vi.clearAllMocks(); mocks.step = null; mocks.nullCalls = 0; mocks.elements.length = 0; });

describe("one invoice payment entry, method then QR", () => {
  it("offers one payment button and no separate QR button", () => {
    renderToStaticMarkup(createElement(InvoiceWorkspace, { data }));
    const buttons = mocks.elements.filter(({ type }) => type === "button");
    const pay = buttons.filter(({ props }) => props.children === APP_UI.paymentRegister.label);
    expect(pay).toHaveLength(1);
    (pay[0].props.onClick as () => void)();
    expect(mocks.changeStep).toHaveBeenCalledExactlyOnceWith("method");
    expect(buttons.some(({ props }) => Array.isArray(props.children) && props.children.includes("QR chuyển khoản"))).toBe(false);
  });
  it("switches from method to QR without running the manual-success callback", () => {
    mocks.step = "method";
    renderToStaticMarkup(createElement(InvoiceWorkspace, { data }));
    const modal = mocks.elements.find(({ type }) => type === RecordPaymentModal)!.props;
    expect(mocks.elements.some(({ type }) => type === InvoiceTransferQrModal)).toBe(false);
    (modal.onBankTransfer as (invoiceId: string) => void)("i");
    expect(mocks.changeStep).toHaveBeenCalledExactlyOnceWith("qr");
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("keeps partial-payment QR open and refreshes the server only after closing", () => {
    mocks.step = "qr";
    renderToStaticMarkup(createElement(InvoiceWorkspace, { data }));
    const qr = mocks.elements.find(({ type }) => type === InvoiceTransferQrModal)!.props;
    expect(qr.invoiceId).toBe("i");
    expect(mocks.elements.some(({ type }) => type === RecordPaymentModal)).toBe(false);
    (qr.onProgress as (progress: unknown) => void)({ invoiceId: "i", status: "POSTED", amount: "7000000", paidAmount: "2000000", remaining: "5000000", latestPaymentAt: null });
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(mocks.changeStep).not.toHaveBeenCalled();
    (qr.onClose as () => void)();
    expect(mocks.changeStep).toHaveBeenCalledExactlyOnceWith(null);
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });
});
