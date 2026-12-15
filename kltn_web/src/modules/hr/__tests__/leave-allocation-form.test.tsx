import React, { isValidElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({ cursor: 0, cells: [] as unknown[], effects: [] as (() => unknown)[] }));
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
    useEffect: (effect: () => unknown) => { hooks.effects.push(effect); },
  };
});
import { AllocationForm, type AllocationContext, type AllocationDetail } from "../components/LeaveAllocationForm";

type Element = ReactElement<Record<string, unknown>>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elements(node.props.children)];
}
function text(node: unknown): string {
  if (Array.isArray(node)) return node.map(text).join("");
  if (isValidElement<Record<string, unknown>>(node)) return text(node.props.children);
  return typeof node === "string" || typeof node === "number" ? String(node) : "";
}
const context = { manage: true, types: [{ code: "ANNUAL", label: "Nghỉ phép năm" }], employees: [] } as unknown as AllocationContext;
const approved = { id: "allocation-demo", revision: 2, userId: "demo-employee", userName: "Nhân viên mẫu", userCode: "NV-DEMO", department: "Kế toán",
  name: "Phép năm 2026", note: "Ghi chú cũ", days: 12, leaveTypeCode: "ANNUAL", leaveTypeLabel: "Nghỉ phép năm", startDate: "2026-01-01", endDate: "2026-12-31",
  status: "APPROVED", createdByName: "HR mẫu", createdAt: "2026-01-01T01:00:00Z", reviewedAt: null, reviewedByName: null,
  canEdit: false, canEditDetails: true, canReview: true, legacy: false, refusalReason: null } as AllocationDetail;
const save = vi.fn(), cancel = vi.fn(), dirtyChange = vi.fn();
function draw(record: AllocationDetail = approved) {
  hooks.cursor = 0; hooks.effects = [];
  const nodes = elements(AllocationForm({ context, record, busy: false, onSave: save, onCancel: cancel, onDirtyChange: dirtyChange,
    actions: dirty => <button type="button" disabled={dirty}>Thu hồi</button>,
  }));
  hooks.effects.forEach(effect => effect()); return nodes;
}
function find(nodes: Element[], predicate: (node: Element) => boolean) { const found = nodes.find(predicate); if (!found) throw Error("Missing form control"); return found; }
const button = (nodes: Element[], label: string) => nodes.find(node => node.type === "button" && text(node) === label);
const change = (node: Element, value: string) => (node.props.onChange as (event: { target: { value: string } }) => void)({ target: { value } });
beforeEach(() => { hooks.cells = []; hooks.cursor = 0; hooks.effects = []; vi.clearAllMocks(); vi.stubGlobal("React", React); });
afterEach(() => vi.unstubAllGlobals());

describe("inline leave allocation editing", () => {
  it("allows approved description, amount and validity edits while locking type and notes", () => {
    const nodes = draw();
    expect(find(nodes, node => node.type === "input" && node.props.value === approved.name).props.disabled).toBe(false);
    expect(find(nodes, node => node.type === "textarea").props.disabled).toBe(true);
    expect(find(nodes, node => node.type === "select").props.disabled).toBe(true);
    expect(find(nodes, node => node.props.type === "number").props.disabled).toBe(false);
    for (const id of ["allocation-start", "allocation-end"]) expect(find(nodes, node => node.props.id === id).props.disabled).toBe(false);
    expect(button(nodes, "Lưu")).toBeUndefined();
    expect(button(nodes, "Thu hồi")?.props.disabled).toBe(false);
  });
  it("shows Save for real changes, keeps revoke visible and hides Save after restoring the original value", () => {
    change(find(draw(), node => node.props.type === "number"), "15");
    let nodes = draw();
    expect(button(nodes, "Lưu")).toBeDefined(); expect(button(nodes, "Thu hồi")?.props.disabled).toBe(true);
    expect(dirtyChange).toHaveBeenLastCalledWith(true);
    change(find(nodes, node => node.props.type === "number"), String(approved.days));
    nodes = draw(); expect(button(nodes, "Lưu")).toBeUndefined();
    expect(dirtyChange).toHaveBeenLastCalledWith(false);
  });
  it("cancels changes in place and submits the edited amount with the existing notes", () => {
    change(find(draw(), node => node.type === "input" && node.props.value === approved.name), "Mô tả mới");
    let nodes = draw();
    (button(nodes, "Hủy thay đổi")!.props.onClick as () => void)();
    expect(button(draw(), "Lưu")).toBeUndefined(); expect(cancel).not.toHaveBeenCalled();
    change(find(draw(), node => node.props.type === "number"), "15"); nodes = draw();
    (find(nodes, node => node.type === "form").props.onSubmit as (event: { preventDefault: () => void }) => void)({ preventDefault: vi.fn() });
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ name: approved.name, note: approved.note, days: 15, leaveTypeCode: "ANNUAL", startDate: approved.startDate, endDate: approved.endDate, userIds: [approved.userId] }));
  });
  it("enables draft amounts and dates according to the server-provided permissions", () => {
    const nodes = draw({ ...approved, status: "PENDING", canEdit: true, canEditDetails: false });
    expect(find(nodes, node => node.type === "select").props.disabled).toBe(false);
    expect(find(nodes, node => node.props.type === "number").props.disabled).toBe(false);
    expect(find(nodes, node => node.props.id === "allocation-start").props.disabled).toBe(false);
  });
  it("prevents saving or editing a record without edit permissions", () => {
    const nodes = draw({ ...approved, canEditDetails: false, canReview: false });
    expect(find(nodes, node => node.type === "input" && node.props.value === approved.name).props.disabled).toBe(true);
    expect(find(nodes, node => node.type === "textarea").props.disabled).toBe(true);
    (find(nodes, node => node.type === "form").props.onSubmit as (event: { preventDefault: () => void }) => void)({ preventDefault: vi.fn() });
    expect(save).not.toHaveBeenCalled(); expect(button(nodes, "Lưu")).toBeUndefined();
  });
});
