import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ replace: vi.fn(), elements: [] as Array<Record<string, unknown>> }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
  usePathname: () => "/finance",
  useSearchParams: () => new URLSearchParams("period=2026-10&keep=value"),
}));
vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof import("react")>(),
  useTransition: () => [false, (run: () => void) => run()],
}));
vi.mock("react/jsx-dev-runtime", async (importOriginal) => {
  const runtime = await importOriginal<{ jsxDEV: (...args: unknown[]) => ReactElement }>();
  return { ...runtime, jsxDEV: (...args: unknown[]) => {
    mocks.elements.push(args[1] as Record<string, unknown>);
    return runtime.jsxDEV(...args);
  } };
});
import { FinancePeriodFilter } from "@/app/(dashboard)/finance/components/FinancePeriodFilter";

describe("shared finance period control", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.elements.length = 0; });
  it("shows one required month control without an all-period option", () => {
    const html = renderToStaticMarkup(createElement(FinancePeriodFilter, { period: "2026-10" }));
    expect(html).toContain("10/2026");
    const field = mocks.elements.find((props) => props.id === "finance-period" && typeof props.onChange === "function");
    expect(field).toMatchObject({ value: "2026-10", required: true, align: "right" });
  });
  it("navigates to September and preserves unrelated URL parameters without scrolling", () => {
    renderToStaticMarkup(createElement(FinancePeriodFilter, { period: "2026-10" }));
    const field = mocks.elements.find((props) => props.id === "finance-period" && typeof props.onChange === "function")!;
    (field.onChange as (period: string) => void)("2026-09");
    expect(mocks.replace).toHaveBeenCalledWith("/finance?period=2026-09&keep=value", { scroll: false });
  });
  it("does not reload the same month", () => {
    renderToStaticMarkup(createElement(FinancePeriodFilter, { period: "2026-10" }));
    const field = mocks.elements.find((props) => props.id === "finance-period" && typeof props.onChange === "function")!;
    (field.onChange as (period: string) => void)("2026-10");
    expect(mocks.replace).not.toHaveBeenCalled();
  });
});
