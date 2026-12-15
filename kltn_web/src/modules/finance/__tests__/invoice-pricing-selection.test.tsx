import React, { isValidElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type EffectCell = { deps?: unknown[]; cleanup?: () => void };
const hooks = vi.hoisted(() => ({ cursor: 0, cells: [] as unknown[], effects: [] as Array<() => void> }));
const mocks = vi.hoisted(() => ({ pricing: vi.fn(), confirmInvoice: vi.fn() }));
vi.mock("react", async original => {
  const actual = await original<typeof import("react")>();
  const slot = (initial: unknown) => {
    const index = hooks.cursor++;
    if (!(index in hooks.cells)) hooks.cells[index] = typeof initial === "function" ? initial() : initial;
    return index;
  };
  return { ...actual,
    useState: (initial: unknown) => {
      const index = slot(initial);
      return [hooks.cells[index], (next: unknown) => { hooks.cells[index] = typeof next === "function" ? next(hooks.cells[index]) : next; }];
    },
    useRef: (initial: unknown) => hooks.cells[slot({ current: initial })],
    useMemo: (run: () => unknown) => run(), useCallback: (run: unknown) => run,
    useEffect: (run: () => (() => void) | void, deps?: unknown[]) => {
      const index = slot({});
      const previous = hooks.cells[index] as EffectCell;
      if (previous.deps && deps && previous.deps.length === deps.length && previous.deps.every((value, i) => Object.is(value, deps[i]))) return;
      hooks.effects.push(() => { previous.cleanup?.(); hooks.cells[index] = { deps, cleanup: run() }; });
    },
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/components/common/ConfirmProvider", () => ({ useConfirm: () => vi.fn(async () => true) }));
vi.mock("../invoice-workspace-actions", () => ({ getInvoicePricingOptionsAction: mocks.pricing, confirmWorkspaceInvoiceAction: mocks.confirmInvoice, getInvoiceWorkspaceAction: vi.fn() }));
vi.mock("../invoice-workflow-actions", () => ({ resetInvoiceToDraftAction: vi.fn() }));
vi.mock("../bank-transfer-actions", () => ({ getInvoiceTransferStatusAction: vi.fn() }));
vi.mock("@/components/ui/date-field", () => ({ DateField: () => null, MonthField: () => null }));
vi.mock("@/app/(dashboard)/finance/components/MisaInvoicePanel", () => ({ MisaInvoicePanel: () => null }));
vi.mock("@/app/(dashboard)/finance/components/RecordPaymentModal", () => ({ RecordPaymentModal: () => null }));
vi.mock("@/app/(dashboard)/finance/components/InvoiceTransferQrModal", () => ({ InvoiceTransferQrModal: () => null }));

import { InvoiceWorkspace } from "@/app/(dashboard)/finance/components/InvoiceWorkspace";
import { MisaInvoicePanel } from "@/app/(dashboard)/finance/components/MisaInvoicePanel";
import type { InvoiceWorkspaceData } from "../invoice-workspace";
import type { InvoiceDraftInput } from "../invoice-draft";

type Element = ReactElement<Record<string, unknown>>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elements(node.props.children)];
}
const find = (nodes: Element[], id: string) => nodes.find(node => node.props.id === id)!;
const choose = (nodes: Element[], id: string, value: string) => (find(nodes, id).props.onChange as (event: unknown) => void)({ target: { value } });
const draft = (nodes: Element[]) => (nodes.find(node => node.type === MisaInvoicePanel)!.props.getDraft as () => InvoiceDraftInput | null)();
const option = (id: string, netAmount: string, vatPercent: number) => ({ id, contractId: id, label: id, description: `Dịch vụ ${id}`, netAmount, vatPercent });
let data: InvoiceWorkspaceData;
function draw() {
  hooks.cursor = 0;
  const nodes = elements(InvoiceWorkspace({ data }));
  const effects = hooks.effects.splice(0);
  effects.forEach(run => run());
  return nodes;
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

beforeEach(() => {
  hooks.cursor = 0; hooks.cells = []; hooks.effects = [];
  vi.clearAllMocks(); mocks.pricing.mockResolvedValue({ success: true, data: [] });
  vi.stubGlobal("React", React);
  vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn(), matchMedia: () => ({ matches: true }) });
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  data = { invoice: null, today: "2026-11-20", company: null, creator: null, canWrite: true, canPay: true,
    customers: [{ id: "a", name: "Khách A", taxCode: "0310000000", address: "Địa chỉ A" }, { id: "b", name: "Khách B", taxCode: "0310000001", address: "Địa chỉ B" }],
  } as InvoiceWorkspaceData;
});
afterEach(() => { hooks.cells.forEach(cell => (cell as EffectCell | null)?.cleanup?.()); vi.unstubAllGlobals(); });

describe("visible customer-specific invoice pricing", () => {
  it("labels the date clearly and keeps an illustrative preview date out of the form", async () => {
    let nodes = draw();
    expect(nodes.find(node => node.props.name === "taxInvoiceDate")?.props.label).toBe("Ngày lập hóa đơn");
    const panel = () => nodes.find(node => node.type === MisaInvoicePanel)!;
    (panel().props.onPreview as (url: string, detail: object) => void)("https://example.invalid/preview", { previewDate: "2026-10-02", dateSource: "document" });
    nodes = draw();
    expect(panel().props.invoiceDate).toBe("");
    expect(nodes.some(node => node.props.role === "status" && String(node.props.children).includes("Ngày lập hóa đơn chưa được chọn"))).toBe(true);
    (panel().props.onPreview as (url: string) => void)("https://example.invalid/issued"); nodes = draw();
    expect(nodes.some(node => node.props.role === "status" && String(node.props.children).includes("Ngày lập hóa đơn chưa được chọn"))).toBe(false);
  });
  it("shows the stored quarter period instead of hiding it behind the month placeholder", async () => {
    data.invoice = { id: "saved", customerId: "a", amount: "7700000", paidAmount: "0", status: "DRAFT", issueDate: "2026-04-01", dueDate: "2026-04-15", period: "2026-Q2", vatPercent: 10, contractId: "contract-a", customer: data.customers[0], vatDemo: null } as InvoiceWorkspaceData["invoice"];
    mocks.pricing.mockResolvedValue({ success: false, error: "Kỳ phí hiện chỉ hỗ trợ theo tháng. Vui lòng chọn tháng để kiểm tra hợp đồng." });
    draw(); await settle(); const nodes = draw();
    expect(find(nodes, "invoice-period").props.value).toBe("2026-Q2");
    expect(nodes.some(node => node.type === "p" && JSON.stringify(node.props.children).includes("Kỳ phí đã lưu:"))).toBe(true);
    expect(find(nodes, "invoice-taxInvoiceDate")).toBeDefined();
    expect(mocks.confirmInvoice).not.toHaveBeenCalled();
  });
  it("keeps the tax date inline and independent of the internal document date", async () => {
    mocks.pricing.mockResolvedValue({ success: true, data: [option("contract-a", "1000000", 10)] });
    let nodes = draw(); choose(nodes, "invoice-customerId", "a"); draw(); await settle(); nodes = draw();
    const internalDate = draft(nodes)!.issueDate;
    const panel = () => nodes.find(node => node.type === MisaInvoicePanel)!;
    (panel().props.onPublicationLockChange as (locked: boolean) => void)(false);
    (panel().props.onInvoiceDateLoad as (date: string) => void)("2026-11-19"); nodes = draw();
    // Changing buyer/period clears the electronic date and ignores the previous context's response.
    expect(find(nodes, "invoice-taxInvoiceDate").props.value).toBe("");
    (find(nodes, "invoice-taxInvoiceDate").props.onChange as (date: string) => void)("2026-11-20"); nodes = draw();
    expect(panel().props.invoiceDate).toBe("2026-11-20");
    expect(draft(nodes)!.issueDate).toBe(internalDate);
    (panel().props.onInvoiceDateLoad as (date: string) => void)("2026-11-19"); nodes = draw();
    expect(find(nodes, "invoice-taxInvoiceDate").props.value).toBe("2026-11-20");
    (panel().props.onPublicationLockChange as (locked: boolean) => void)(true); nodes = draw();
    expect(find(nodes, "invoice-taxInvoiceDate").type).toBe("p");
  });

  it("shows the contract selector before editing the service line and fills one matching contract", async () => {
    mocks.pricing.mockResolvedValue({ success: true, data: [option("contract-a", "1000000", 10)] });
    let nodes = draw();
    expect(find(nodes, "invoice-contractId").type).toBe("select");
    choose(nodes, "invoice-customerId", "a"); nodes = draw();
    expect(find(nodes, "invoice-contractId").props.disabled).toBe(true);
    await settle(); nodes = draw();
    expect(draft(nodes)).toMatchObject({ customerId: "a", buyerAddress: "Địa chỉ A", contractId: "contract-a", description: "Dịch vụ contract-a", netAmount: "1000000", vatPercent: 10, amount: "1100000" });
  });

  it("clears old buyer pricing and requires an explicit choice when the new customer has multiple contracts", async () => {
    mocks.pricing.mockResolvedValueOnce({ success: true, data: [option("contract-a", "1000000", 10)] })
      .mockResolvedValueOnce({ success: true, data: [option("b1", "2000000", 8), option("b2", "3000000", 5)] });
    let nodes = draw(); choose(nodes, "invoice-customerId", "a"); draw(); await settle(); nodes = draw();
    choose(nodes, "invoice-customerId", "b"); draw(); await settle(); nodes = draw();
    expect(find(nodes, "invoice-contractId").props.value).toBe("");
    expect(draft(nodes)).toBeNull(); expect(mocks.confirmInvoice).not.toHaveBeenCalled();
    choose(nodes, "invoice-contractId", "b2"); nodes = draw();
    expect(draft(nodes)).toMatchObject({ customerId: "b", buyerAddress: "Địa chỉ B", contractId: "b2", description: "Dịch vụ b2", netAmount: "3000000", vatPercent: 5, amount: "3150000" });
  });

  it("rechecks contract prices on period changes while retaining invoice and payment dates", async () => {
    mocks.pricing.mockResolvedValueOnce({ success: true, data: [option("contract-a", "1000000", 10)] })
      .mockResolvedValueOnce({ success: true, data: [option("contract-a", "2000000", 8)] });
    let nodes = draw(); choose(nodes, "invoice-customerId", "a"); draw(); await settle(); nodes = draw();
    const previous = draft(nodes)!;
    (find(nodes, "invoice-period").props.onChange as (period: string) => void)("2026-12");
    draw(); await settle(); nodes = draw();
    expect(mocks.pricing).toHaveBeenLastCalledWith("a", "2026-12");
    expect(draft(nodes)).toMatchObject({ netAmount: "2000000", vatPercent: 8, amount: "2160000", period: "2026-12", issueDate: previous.issueDate, dueDate: previous.dueDate });
  });

  it("ignores a stale customer response even before the new effect runs", async () => {
    let resolveOld!: (value: unknown) => void;
    mocks.pricing.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
      .mockResolvedValueOnce({ success: true, data: [option("contract-b", "5000000", 0)] });
    let nodes = draw(); choose(nodes, "invoice-customerId", "a"); nodes = draw();
    choose(nodes, "invoice-customerId", "b");
    resolveOld({ success: true, data: [option("contract-a", "1000000", 10)] }); await settle();
    draw(); await settle(); nodes = draw();
    expect(draft(nodes)).toMatchObject({ customerId: "b", contractId: "contract-b", netAmount: "5000000", amount: "5000000", vatPercent: 0 });
  });

  it("blocks creation instead of offering manual entry when no contract is eligible", async () => {
    mocks.pricing.mockResolvedValue({ success: true, data: [], blocked: [{ id: "contract-b", label: "HD-B", reason: "Chưa cấu hình phí mỗi kỳ" }] });
    let nodes = draw(); choose(nodes, "invoice-customerId", "b"); draw(); await settle(); nodes = draw();
    expect(nodes.some(node => node.type === "option" && node.props.value === "MANUAL")).toBe(false);
    expect(nodes.some(node => node.props.href === "/contracts/contract-b")).toBe(true);
    expect(find(nodes, "invoice-netAmount").type).toBe("p");
    expect(draft(nodes)).toBeNull();
    expect(mocks.confirmInvoice).not.toHaveBeenCalled();
  });

  it("does not overwrite saved draft pricing when loading available contracts", async () => {
    data.invoice = { id: "saved", customerId: "a", amount: "550000", paidAmount: "0", status: "DRAFT", issueDate: "2026-11-20", dueDate: "2026-12-05", period: "2026-11", vatPercent: 10, contractId: "contract-a", contract: { serviceType: "Giá đã thỏa thuận" }, customer: data.customers[0], vatDemo: null } as InvoiceWorkspaceData["invoice"];
    mocks.pricing.mockResolvedValue({ success: true, data: [option("contract-a", "1000000", 8)] });
    draw(); await settle(); const nodes = draw();
    expect(draft(nodes)).toBeNull();
    choose(nodes, "invoice-contractId", "contract-a");
    expect(draft(draw())).toMatchObject({ netAmount: "1000000", vatPercent: 8, amount: "1080000" });
  });
});
