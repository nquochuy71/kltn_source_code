import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BankTransferTab } from "../BankTransferTab";
import { InvoiceTransferQrModal } from "../InvoiceTransferQrModal";

const actions = vi.hoisted(() => ({ setup: vi.fn(), list: vi.fn(), create: vi.fn(), status: vi.fn(), reconcile: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/components/common/ConfirmProvider", () => ({ useConfirm: () => vi.fn() }));
vi.mock("@/modules/finance/actions", () => ({ getInvoicesAction: vi.fn() }));
vi.mock("@/modules/finance/bank-transfer-actions", () => ({ getBankTransferSetupAction: actions.setup, getBankTransfersAction: actions.list, createInvoicePaymentRequestAction: actions.create, getInvoiceTransferStatusAction: actions.status, reconcileBankTransferAction: actions.reconcile }));
vi.mock("@radix-ui/react-dialog", async () => {
  const { createElement, Fragment } = await import("react");
  type ChildrenProps = { children?: React.ReactNode };
  const container = ({ children }: ChildrenProps) => createElement(Fragment, null, children);
  return {
    Root: container, Portal: container,
    Overlay: () => null,
    Content: ({ children }: ChildrenProps) => createElement("section", { role: "dialog" }, children),
    Title: ({ children }: ChildrenProps) => createElement("h2", null, children),
    Description: ({ children }: ChildrenProps) => createElement("p", null, children),
    Close: ({ children }: ChildrenProps) => createElement("button", null, children),
  };
});

beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("React", React); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("bank transfer UI safety", () => {
  it("clearly labels the transfers tab as simulation and does not fetch on server render", () => {
    const html = renderToStaticMarkup(React.createElement(BankTransferTab));
    expect(html).toContain("Test mode");
    expect(html).toContain("không chuyển tiền thật");
    expect(html).toContain("Đang tải giao dịch");
    expect(html).toContain('id="bank-transfer-status"');
    expect(html).toContain("Không ghi thu");
    expect(actions.setup).not.toHaveBeenCalled();
    expect(actions.list).not.toHaveBeenCalled();
    expect(actions.reconcile).not.toHaveBeenCalled();
  });

  it("shows a test-only warning before creating the on-demand QR", () => {
    const html = renderToStaticMarkup(React.createElement(InvoiceTransferQrModal, { invoiceId: "invoice-test", initialProgress: { status: "POSTED", amount: "10000000", paidAmount: "0" }, onClose: vi.fn(), onProgress: vi.fn() }));
    expect(html).toContain("QR chuyển khoản · Test mode");
    expect(html).toContain("Không quét QR để chuyển tiền thật");
    expect(html).toContain("Đang tạo QR chuyển khoản");
    expect(actions.create).not.toHaveBeenCalled();
    expect(actions.status).not.toHaveBeenCalled();
    expect(html).not.toContain("<img");
  });
});
