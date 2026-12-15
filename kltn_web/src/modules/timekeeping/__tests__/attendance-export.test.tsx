import React, { isValidElement, type ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { utils, type WorkBook } from "xlsx";
import type { MonthlyTimesheetRow } from "../monthly-timesheet-service";

const hooks = vi.hoisted(() => ({ cursor: 0, cells: [] as unknown[], effects: [] as (() => unknown)[] }));
const mocks = vi.hoisted(() => ({ daily: vi.fn(), monthly: vi.fn(), writeFile: vi.fn() }));
vi.mock("react", async original => {
  const actual = await original<typeof import("react")>();
  return { ...actual,
    useState: (initial: unknown) => {
      const index = hooks.cursor++;
      if (!(index in hooks.cells)) hooks.cells[index] = typeof initial === "function" ? initial() : initial;
      return [hooks.cells[index], (value: unknown) => { hooks.cells[index] = value; }];
    },
    useMemo: (factory: () => unknown) => factory(),
    useEffect: (effect: () => unknown) => { hooks.effects.push(effect); },
  };
});
vi.mock("xlsx", async original => ({ ...await original<typeof import("xlsx")>(), writeFile: mocks.writeFile }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/UserProfilePopover", () => ({ UserProfilePopover: () => null }));
vi.mock("@/app/(dashboard)/hr/bang-cong/AttendanceAdjustmentModal", () => ({ AttendanceAdjustmentModal: () => null }));
vi.mock("@/modules/timekeeping/timesheet-actions", () => ({ getDailyAttendanceAction: mocks.daily, getMonthlyTimesheetAction: mocks.monthly }));
import AttendanceManagementPage from "@/app/(dashboard)/hr/bang-cong/page";
import { MonthlyAttendanceMatrix } from "@/app/(dashboard)/hr/bang-cong/MonthlyAttendanceMatrix";

type Element = ReactElement<Record<string, unknown>>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  return isValidElement<Record<string, unknown>>(node) ? [node, ...elements(node.props.children)] : [];
}
function find(nodes: Element[], predicate: (node: Element) => boolean) {
  const node = nodes.find(predicate);
  if (!node) throw new Error("Expected attendance control");
  return node;
}
function draw() {
  hooks.cursor = 0;
  hooks.effects = [];
  return elements(AttendanceManagementPage());
}
function button(nodes: Element[], label: string) {
  return find(nodes, node => (node.type === "button" || (typeof node.type === "function" && node.type.name === "TabButton"))
    && (node.props.children === label || (Array.isArray(node.props.children) && node.props.children.includes(label))));
}
function monthlyMatrix(nodes: Element[]) {
  const view = find(nodes, node => typeof node.type === "function" && node.type.name === "MonthlyView");
  const renderView = view.type as (props: Element["props"]) => ReactElement;
  return find(elements(renderView(view.props)), node => node.type === MonthlyAttendanceMatrix);
}
function row(code: string, departmentName: string, missingDays: number): MonthlyTimesheetRow {
  return { userId: code, employeeCode: code, employeeName: `Nhân viên ${code}`, departmentName, missingDays,
    scheduledDays: 22, elapsedScheduledDays: 1, presentDays: 1, remoteDays: 0, paidLeaveDays: 0, otherLeaveDays: 0,
    absentDays: missingDays, creditedDays: 1, calendarCreditDays: 0, lateCount: 0, earlyLeaveCount: 0, totalHours: 8, days: [] };
}
function exportedEmployeeCodes() {
  const workbook = mocks.writeFile.mock.lastCall?.[0] as WorkBook;
  return utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets["Bảng công tháng"]).map(item => item["Mã nhân viên"]);
}

afterEach(() => vi.unstubAllGlobals());

describe("attendance Excel export", () => {
  it("uses the same department, missing-credit and search filters as the monthly matrix", async () => {
    vi.stubGlobal("React", React);
    hooks.cells = [];
    const rows = [row("NV01", "Kế toán", 1), row("NV02", "Kế toán", 0), row("NV03", "Kinh doanh", 1)];
    mocks.monthly.mockResolvedValue({ success: true, data: { rows, scheduledDays: 22, elapsedScheduledDays: 1 } });

    (button(draw(), "Theo tháng").props.onClick as () => void)();
    draw();
    hooks.effects.forEach(effect => effect());
    await Promise.resolve();
    const matrix = monthlyMatrix(draw());
    const controls = elements(MonthlyAttendanceMatrix(matrix.props as React.ComponentProps<typeof MonthlyAttendanceMatrix>));
    const department = find(controls, node => node.props["aria-label"] === "Lọc phòng ban trong ma trận");
    (department.props.onChange as (event: unknown) => void)({ target: { value: "Kế toán" } });

    const departmentPage = draw();
    expect(monthlyMatrix(departmentPage).props.rows).toEqual(rows.slice(0, 2));
    (button(departmentPage, " Xuất Excel").props.onClick as () => void)();
    expect(exportedEmployeeCodes()).toEqual(["NV01", "NV02"]);

    const matrixFilters = monthlyMatrix(departmentPage).props.filters as NonNullable<React.ComponentProps<typeof MonthlyAttendanceMatrix>["filters"]>;
    matrixFilters.onChange({ ...matrixFilters.value, onlyMissing: true });
    const missingPage = draw();
    expect(monthlyMatrix(missingPage).props.rows).toEqual([rows[0]]);
    (button(missingPage, " Xuất Excel").props.onClick as () => void)();
    expect(exportedEmployeeCodes()).toEqual(["NV01"]);
    matrixFilters.onChange({ ...matrixFilters.value, onlyMissing: true, query: "NV02" });
    expect(button(draw(), " Xuất Excel").props.disabled).toBe(true);
  });
});
