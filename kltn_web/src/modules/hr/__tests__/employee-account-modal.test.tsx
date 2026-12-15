import React, { isValidElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({ cursor: 0, cells: [] as unknown[] }));
const mocks = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), options: vi.fn(), profiles: vi.fn(), hrOptions: vi.fn(), push: vi.fn(), error: vi.fn(), saved: vi.fn(), close: vi.fn() }));
vi.mock("react", async (original) => {
  const actual = await original<typeof import("react")>();
  return { ...actual,
    useState: (initial: unknown) => {
      const index = hooks.cursor++;
      if (!(index in hooks.cells)) hooks.cells[index] = typeof initial === "function" ? initial() : initial;
      return [hooks.cells[index], (value: unknown) => {
        hooks.cells[index] = typeof value === "function" ? value(hooks.cells[index]) : value;
      }];
    },
    useMemo: (factory: () => unknown) => factory(), useEffect: () => undefined,
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: mocks.error } }));
vi.mock("@/components/ui/date-field", () => ({ DateField: () => null }));
vi.mock("@/modules/admin/user-actions", () => ({ createUserAction: mocks.create, updateUserAction: mocks.update, getEmployeeCreationOptionsAction: mocks.options }));
vi.mock("@/modules/hr/actions", () => ({ getEmployeeProfilesAction: mocks.profiles, getHrOptionsAction: mocks.hrOptions }));
import EmployeeHrPage from "@/app/(dashboard)/hr/nhan-vien/page";
import { EmployeeAccountModal, type EmployeeAccountModalProps } from "../components/EmployeeAccountModal";
import type { AdminUserItem } from "@/modules/admin/user-actions";

type Element = ReactElement<Record<string, unknown>>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elements(node.props.children)];
}
function text(node: unknown): string {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(text).join("");
  return isValidElement<Record<string, unknown>>(node) ? text(node.props.children) : "";
}
function draw(component: () => ReactElement) { hooks.cursor = 0; return elements(component()); }
function find(nodes: Element[], predicate: (element: Element) => boolean) {
  const element = nodes.find(predicate);
  if (!element) throw new Error("Expected form element");
  return element;
}
const options = { users: [], departments: [{ id: "hr", name: "Nhân sự" }], positions: [{ id: "hr-staff", name: "Nhân viên", departmentId: "hr" }] };
const props: EmployeeAccountModalProps = { ...options, onSaved: mocks.saved, onClose: mocks.close };
beforeEach(() => {
  hooks.cursor = 0; hooks.cells = []; vi.clearAllMocks(); vi.stubGlobal("React", React);
  mocks.options.mockResolvedValue({ success: true, data: options });
  mocks.profiles.mockResolvedValue({ success: true, data: [] });
  mocks.hrOptions.mockResolvedValue({ success: true, data: { ...options, leaveApprovers: [] } });
  mocks.create.mockResolvedValue({ success: true }); mocks.update.mockResolvedValue({ success: true });
});
afterEach(() => vi.unstubAllGlobals());

describe("employee creation directly from the HR list", () => {
  it("opens the shared modal on the current page and refreshes the list after saving", async () => {
    let nodes = draw(EmployeeHrPage);
    const button = find(nodes, node => node.type === "button" && text(node).includes("Thêm Nhân Viên Mới"));
    await (button.props.onClick as () => Promise<void>)();
    nodes = draw(EmployeeHrPage);
    const modal = find(nodes, node => node.type === EmployeeAccountModal);
    expect(modal.props.departments).toEqual(options.departments);
    expect(mocks.push).not.toHaveBeenCalled();
    await (modal.props.onSaved as () => Promise<void>)();
    expect(mocks.profiles).toHaveBeenCalledOnce();
    expect(mocks.hrOptions).toHaveBeenCalledOnce();
  });
  it("keeps the user on the HR list when creation permission is denied", async () => {
    mocks.options.mockResolvedValue({ success: false, error: "Bạn chưa có quyền tạo tài khoản." });
    const button = find(draw(EmployeeHrPage), node => node.type === "button" && text(node).includes("Thêm Nhân Viên Mới"));
    await (button.props.onClick as () => Promise<void>)();
    expect(draw(EmployeeHrPage).some(node => node.type === EmployeeAccountModal)).toBe(false);
    expect(mocks.error).toHaveBeenCalledWith("Bạn chưa có quyền tạo tài khoản.");
    expect(mocks.push).not.toHaveBeenCalled();
  });
});

describe("shared employee account form", () => {
  function fillAccount() {
    let nodes = draw(() => EmployeeAccountModal(props));
    const name = find(nodes, node => node.type === "input" && node.props.placeholder === "VD: Nguyễn Văn An");
    (name.props.onChange as (event: unknown) => void)({ target: { value: "Nhân viên mới" } });
    nodes = draw(() => EmployeeAccountModal(props));
    const email = find(nodes, node => node.type === "input" && node.props.type === "email");
    (email.props.onChange as (event: unknown) => void)({ target: { value: "new@example.test" } });
    return draw(() => EmployeeAccountModal(props));
  }
  it("creates both account and profile with the existing action and refreshes its host", async () => {
    const form = find(fillAccount(), node => node.type === "form");
    await (form.props.onSubmit as (event: unknown) => Promise<void>)({ preventDefault: vi.fn() });
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ name: "Nhân viên mới", email: "new@example.test", role: "ACCOUNTANT", departmentId: "hr", positionId: "hr-staff", contractType: "Chính thức" }));
    expect(mocks.close).toHaveBeenCalledOnce();
    expect(mocks.saved).toHaveBeenCalledOnce();
  });
  it("keeps the form open and avoids refreshing when creation fails", async () => {
    mocks.create.mockResolvedValue({ success: false, error: "Email đã tồn tại" });
    const form = find(fillAccount(), node => node.type === "form");
    await (form.props.onSubmit as (event: unknown) => Promise<void>)({ preventDefault: vi.fn() });
    expect(mocks.error).toHaveBeenCalledWith("Email đã tồn tại");
    expect(mocks.saved).not.toHaveBeenCalled();
    expect(mocks.close).not.toHaveBeenCalled();
  });
  it("preserves the admin edit flow and uses the existing employee ID", async () => {
    const employee: AdminUserItem = {
      id: "existing", name: "Nhân viên hiện tại", email: "existing@example.test", role: "HR", active: true,
      createdAt: new Date(), departmentId: "hr", departmentName: "Nhân sự", positionId: "hr-staff",
      positionName: "Nhân viên", supervisorId: null, supervisorName: null, profile: null,
    };
    const nodes = draw(() => EmployeeAccountModal({ ...props, employee }));
    const form = find(nodes, node => node.type === "form");
    await (form.props.onSubmit as (event: unknown) => Promise<void>)({ preventDefault: vi.fn() });
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ id: "existing", name: employee.name, role: "HR" }));
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.saved).toHaveBeenCalledOnce();
  });
});
