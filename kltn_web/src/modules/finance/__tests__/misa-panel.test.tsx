import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ values: [] as unknown[], index: 0 }));
vi.mock("react", async (original) => ({ ...await original<typeof import("react")>(), useState: (initial: unknown) => [state.index < state.values.length ? state.values[state.index++] : initial, vi.fn()] }));
vi.mock("@/components/common/ConfirmProvider", () => ({ useConfirm: () => vi.fn() }));
vi.mock("../misa-actions", () => ({ getMisaInvoiceAction: vi.fn(), checkMisaSetupAction: vi.fn(), prepareMisaInvoiceAction: vi.fn(), previewMisaInvoiceAction: vi.fn(), publishMisaInvoiceAction: vi.fn(), syncMisaInvoiceAction: vi.fn() }));
import { MisaInvoicePanel } from "@/app/(dashboard)/finance/components/MisaInvoicePanel";
beforeEach(() => { state.values = []; state.index = 0; });
function render(canWrite = true, blocked = false) { return renderToStaticMarkup(createElement(MisaInvoicePanel, { invoiceId: "test-invoice", canWrite, blocked })); }
describe("MISA inline invoice controls", () => {
  it("renders loading without falsely showing issued status", () => { const html = render(); expect(html).toContain("Đang xử lý hóa đơn điện tử"); expect(html).not.toContain("Tải hóa đơn"); });
  it("disables publication and preview when the MISA configuration is unavailable", () => {
    state.values = [{ ready: false, reason: "MISA test chưa bật", issue: null }, false, false, false];
    const html = render(); expect(html).toContain("MISA test chưa bật"); expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Phát hành/);
  });
  it("offers publication for a configured invoice before sending", () => {
    state.values = [{ ready: true, series: "1K26TYY", issue: null }, false, false, false];
    const html = render(); expect(html).toContain(">Phát hành<"); expect(html).not.toMatch(/<button[^>]*\sdisabled=""/); expect(html).toContain("Xem trước");
  });
  it("does not offer publication again for UNKNOWN", () => {
    state.values = [{ ready: true, issue: { status: "UNKNOWN", attemptedAt: "2026-10-15", series: "1K26TYY", sendTaxStatus: null, reconcileAttempts: 1 } }, false, false, false];
    const html = render(); expect(html).toContain("Chờ đối soát MISA"); expect(html).not.toContain(">Phát hành<");
  });
  it("allows viewers to download issued documents but not perform provider operations", () => {
    state.values = [{ ready: true, issue: { status: "ISSUED", attemptedAt: "2026-10-15", series: "1K26TYY", invoiceNo: "00001", sendTaxStatus: 2 } }, false, false, false];
    const html = render(false); expect(html).toContain(">PDF<"); expect(html).toContain(">XML<"); expect(html).not.toContain(">Phát hành<");
    expect(html).toContain("Xem trước");
    expect(html).toContain("/misa/download?format=Pdf");
    expect(html).not.toContain("blob:");
  });
  it("shows the actual date rejection instead of hiding it behind reconciliation text", () => {
    state.values = [{ ready: true, issue: { status: "FAILED", errorCode: "InvalidInvoiceDate" } }, false, false, false];
    const html = render();
    expect(html).toContain('role="alert"'); expect(html).toContain("Ngày hóa đơn không hợp lệ");
    expect(html).not.toContain("Chờ đối soát MISA");
  });
});
