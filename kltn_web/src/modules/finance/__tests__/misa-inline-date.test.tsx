import React, { isValidElement, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ index: 0, values: [] as unknown[] }));
const mocks = vi.hoisted(() => ({ prepare: vi.fn(), preview: vi.fn(), publish: vi.fn(), load: vi.fn(), confirm: vi.fn(), error: vi.fn() }));
vi.mock("react", async original => ({ ...await original<typeof import("react")>(),
  useState: (initial: unknown) => [state.values[state.index++] ?? initial, vi.fn()],
  useRef: () => ({ current: false }), useEffect: vi.fn(), useCallback: (fn: unknown) => fn,
}));
vi.mock("@/components/common/ConfirmProvider", () => ({ useConfirm: () => mocks.confirm }));
vi.mock("sonner", () => ({ toast: { error: mocks.error, success: vi.fn(), message: vi.fn() } }));
vi.mock("../misa-actions", () => ({ getMisaInvoiceAction: mocks.load, prepareMisaInvoiceAction: mocks.prepare, previewMisaInvoiceAction: mocks.preview, publishMisaInvoiceAction: mocks.publish }));
import { MisaInvoicePanel } from "@/app/(dashboard)/finance/components/MisaInvoicePanel";

type Element = ReactElement<Record<string, unknown>>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elements(node.props.children)];
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal("React", React);
  state.index = 0; state.values = [{ ready: true, series: "1K26TYY", issue: null }, false, false, false];
  mocks.confirm.mockResolvedValue(true);
  mocks.prepare.mockResolvedValue({ success: true, data: { refId: "ref", payloadHash: "hash", publishable: true, series: "1K26TYY", previewUrl: "https://example.invalid/preview" } });
  mocks.preview.mockResolvedValue({ success: true, data: { previewUrl: "https://example.invalid/preview", previewDate: "2026-10-02", dateSource: "document", publishable: false } });
  mocks.publish.mockResolvedValue({ success: true, data: { status: "QUEUED" } });
  mocks.load.mockResolvedValue({ success: true, data: { ready: true, issue: null } });
});

describe("inline date used directly by MISA buttons", () => {
  it("publishes the selected date without a basis form or checkbox", async () => {
    const nodes = elements(MisaInvoicePanel({ invoiceId: "i", invoiceDate: "2026-11-20", canWrite: true, blocked: false }));
    const publish = nodes.find(node => node.type === "button" && node.props.children === "Phát hành")!;
    (publish.props.onClick as () => void)(); await settle();
    expect(mocks.prepare).toHaveBeenCalledWith({ invoiceId: "i", date: { invoiceDate: "2026-11-20" } });
    expect(mocks.preview).not.toHaveBeenCalled();
    expect(mocks.publish).toHaveBeenCalledWith({ invoiceId: "i", refId: "ref", payloadHash: "hash", sandboxConfirmed: true });
    expect(nodes.some(node => node.props.role === "dialog" || node.type === "input")).toBe(false);
  });
  it("reports a missing date instead of opening another dialog", async () => {
    const onDateError = vi.fn();
    const nodes = elements(MisaInvoicePanel({ invoiceId: "i", invoiceDate: "", onInvoiceDateError: onDateError, canWrite: true, blocked: false }));
    (nodes.find(node => node.type === "button" && node.props.children === "Phát hành")!.props.onClick as () => void)(); await settle();
    expect(onDateError).toHaveBeenCalledWith(expect.stringContaining("chọn ngày lập hóa đơn"));
    expect(mocks.prepare).not.toHaveBeenCalled(); expect(mocks.preview).not.toHaveBeenCalled(); expect(mocks.publish).not.toHaveBeenCalled();
  });
  it("shows the backend date error and does not publish", async () => {
    mocks.prepare.mockResolvedValue({ success: false, error: "Đã quá hạn ký/gửi. Không tự đổi ngày hóa đơn." });
    const nodes = elements(MisaInvoicePanel({ invoiceId: "i", invoiceDate: "2026-10-01", canWrite: true, blocked: false }));
    (nodes.find(node => node.type === "button" && node.props.children === "Phát hành")!.props.onClick as () => void)(); await settle();
    expect(mocks.error).toHaveBeenCalledWith("Đã quá hạn ký/gửi. Không tự đổi ngày hóa đơn.");
    expect(mocks.publish).not.toHaveBeenCalled();
  });
  it("opens a view-only preview without asking for a date or preparing publication", async () => {
    const onDateError = vi.fn(), onDateLoad = vi.fn(), onPreview = vi.fn();
    const nodes = elements(MisaInvoicePanel({ invoiceId: "i", invoiceDate: "", onInvoiceDateError: onDateError, onInvoiceDateLoad: onDateLoad, onPreview, canWrite: true, blocked: false }));
    (nodes.find(node => node.type === "button" && node.props.children === "Xem trước")!.props.onClick as () => void)(); await settle();
    expect(mocks.preview).toHaveBeenCalledWith({ invoiceId: "i" });
    expect(onPreview).toHaveBeenLastCalledWith("https://example.invalid/preview", { previewDate: "2026-10-02", dateSource: "document" });
    expect(onDateError).not.toHaveBeenCalled(); expect(onDateLoad).not.toHaveBeenCalled();
    expect(mocks.prepare).not.toHaveBeenCalled(); expect(mocks.publish).not.toHaveBeenCalled();
  });
});
