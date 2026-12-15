import React, { type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Exercise the loading effect and re-render its result without browser hardware.
const hooks = vi.hoisted(() => ({
  cursor: 0, cells: [] as unknown[], effects: [] as Array<() => void | (() => void)>,
  work: [] as Promise<unknown>[],
}));
const mocks = vi.hoisted(() => ({ today: vi.fn(), history: vi.fn(), gps: vi.fn() }));
vi.mock("react", async (original) => {
  const actual = await original<typeof import("react")>();
  function cell(initial: unknown) {
    const index = hooks.cursor++;
    if (!(index in hooks.cells)) hooks.cells[index] = typeof initial === "function" ? initial() : initial;
    return index;
  }
  return {
    ...actual,
    useState: (initial: unknown) => {
      const index = cell(initial);
      return [hooks.cells[index], (value: unknown) => {
        hooks.cells[index] = typeof value === "function" ? value(hooks.cells[index]) : value;
      }];
    },
    useRef: (initial: unknown) => hooks.cells[cell({ current: initial })],
    useCallback: (callback: unknown) => callback,
    useEffect: (effect: () => void | (() => void)) => { hooks.effects.push(effect); },
    useTransition: () => [false, (work: () => unknown) => { hooks.work.push(Promise.resolve(work())); }],
  };
});
vi.mock("@/modules/timekeeping/actions", () => ({
  getTodayTimekeepingStatus: mocks.today, getUserTimekeepingLogs: mocks.history,
  checkInAction: vi.fn(), checkOutAction: vi.fn(),
}));
import { TimekeepingModal } from "../TimekeepingModal";

const props = { isOpen: true, onClose: vi.fn(), user: { id: "employee", name: "Nhân viên", email: "employee@example.test", role: "ACCOUNTANT" } };
let cleanups: Array<void | (() => void)> = [];
function draw() {
  hooks.cursor = 0;
  const child = TimekeepingModal(props) as ReactElement<typeof props>;
  const Content = child.type as (value: typeof props) => ReactElement;
  return renderToStaticMarkup(Content(child.props));
}
function context(isWorkingDay: boolean, name: string | null = null, type = "HOLIDAY") {
  return {
    success: true, log: null,
    activeSetting: { rolesRequireSelfie: ["ACCOUNTANT"], lateThreshold: "08:30", standardCheckOut: "17:00" },
    calendarDay: { date: "2026-11-19", isWorkingDay, weekdayCode: "T5", exception: name ? { name, type } : null },
  };
}
async function open() {
  draw();
  cleanups = hooks.effects.splice(0).map(effect => effect());
  await Promise.all(hooks.work);
  return draw();
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.stubGlobal("React", React);
  vi.stubGlobal("navigator", { geolocation: { getCurrentPosition: mocks.gps } });
  hooks.cursor = 0; hooks.cells = []; hooks.effects = []; hooks.work = []; cleanups = [];
  mocks.history.mockResolvedValue({ success: true, logs: [] });
});
afterEach(() => {
  cleanups.forEach(cleanup => cleanup?.());
  vi.useRealTimers(); vi.unstubAllGlobals();
});

describe("attendance calendar notice on opening", () => {
  it.each([
    ["HOLIDAY", "Quốc tế đàn ông"], ["COMPANY_OFF", "Nghỉ toàn công ty"], ["WEEKLY", null],
  ])("shows %s before collecting GPS or selfie", async (type, name) => {
    mocks.today.mockResolvedValue(context(false, name, type));
    const html = await open();
    expect(html).toContain(`Hôm nay là ngày nghỉ: ${name || "Nghỉ theo lịch tuần"}`);
    expect(html).toContain("Lịch sử chấm công");
    expect(html).not.toContain("Mở Camera");
    expect(html).not.toContain("Check-in Vào ca");
    expect(mocks.gps).not.toHaveBeenCalled();
  });
  it("keeps evidence controls hidden until the calendar arrives", async () => {
    mocks.today.mockReturnValue(new Promise(() => {}));
    expect(draw()).toContain("Đang tải lịch chấm công");
    cleanups = hooks.effects.splice(0).map(effect => effect());
    expect(draw()).not.toContain("Mở Camera");
    expect(mocks.gps).not.toHaveBeenCalled();
  });
  it("enables the usual attendance form on a working day", async () => {
    mocks.today.mockResolvedValue(context(true));
    const html = await open();
    expect(html).toContain("Check-in Vào ca");
    expect(html).toContain("Mở Camera");
    expect(mocks.gps).toHaveBeenCalledOnce();
  });
  it("preserves checkout for an existing open attendance on a newly declared day off", async () => {
    mocks.today.mockResolvedValue({ ...context(false, "Nghỉ công ty"), log: { checkInTime: new Date(), checkOutTime: null } });
    const html = await open();
    expect(html).toContain("Hôm nay là ngày nghỉ: Nghỉ công ty");
    expect(html).toContain("Check-out Tan ca");
    expect(mocks.gps).toHaveBeenCalledOnce();
  });
  it("shows a retry message and avoids GPS if the calendar cannot load", async () => {
    mocks.today.mockRejectedValue(new Error("Network unavailable"));
    const html = await open();
    expect(html).toContain("Không thể tải lịch chấm công");
    expect(html).toContain("Thử lại");
    expect(html).not.toContain("Mở Camera");
    expect(mocks.gps).not.toHaveBeenCalled();
  });
  it("does not request location if the modal closed while loading", async () => {
    let resolve: (value: ReturnType<typeof context>) => void = () => {};
    mocks.today.mockReturnValue(new Promise<ReturnType<typeof context>>(done => { resolve = done; }));
    draw();
    cleanups = hooks.effects.splice(0).map(effect => effect());
    cleanups.forEach(cleanup => cleanup?.());
    cleanups = [];
    resolve(context(true));
    await Promise.all(hooks.work);
    expect(mocks.gps).not.toHaveBeenCalled();
  });
});
