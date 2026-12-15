import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  pending: false,
  query: "q=ke+toan&status=ACTIVE&page=3&size=10",
  elements: [] as Array<Record<string, unknown>>,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
  usePathname: () => "/customers",
  useSearchParams: () => new URLSearchParams(mocks.query),
}));
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useTransition: () => [mocks.pending, (run: () => void) => run()],
}));
vi.mock("react/jsx-dev-runtime", async (original) => {
  const runtime = await original<{ jsxDEV: (...args: unknown[]) => ReactElement }>();
  return { ...runtime, jsxDEV: (...args: unknown[]) => {
    mocks.elements.push(args[1] as Record<string, unknown>);
    return runtime.jsxDEV(...args);
  } };
});

import { TablePagination } from "@/components/ui/table-pagination";
import { Pagination } from "@/components/common/Pagination";

const control = (label: string) => mocks.elements.find(props => props["aria-label"] === label)!;

describe("shared table pagination", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.elements.length = 0;
    mocks.pending = false;
    mocks.query = "q=ke+toan&status=ACTIVE&page=3&size=10";
  });

  it("shows total, numbered pages and row count options even for an empty table", () => {
    const html = renderToStaticMarkup(createElement(TablePagination, {
      page: 1, total: 0, pageSize: 10, onPageChange: vi.fn(), onPageSizeChange: vi.fn(),
    }));
    expect(html).toContain("Tổng cộng 0 bản ghi");
    expect(control("Trang 1")["aria-current"]).toBe("page");
    expect(control("Trang trước").disabled).toBe(true);
    expect(control("Trang sau").disabled).toBe(true);
    for (const size of [10, 25, 50, 100]) expect(html).toContain(`value="${size}"`);
  });

  it("supports numbered navigation and compact gaps for large tables", () => {
    const onPageChange = vi.fn();
    const onPageSizeChange = vi.fn();
    const html = renderToStaticMarkup(createElement(TablePagination, {
      page: 10, total: 200, pageSize: 10, onPageChange, onPageSizeChange,
    }));
    expect(html).toContain("…");
    expect(control("Trang 10")["aria-current"]).toBe("page");
    (control("Trang sau").onClick as () => void)();
    (control("Trang 1").onClick as () => void)();
    (control("Số dòng mỗi trang").onChange as (event: unknown) => void)({ target: { value: "50" } });
    expect(onPageChange.mock.calls).toEqual([[11], [1]]);
    expect(onPageSizeChange).toHaveBeenCalledWith(50);
  });

  it("clamps the displayed page after records are removed", () => {
    renderToStaticMarkup(createElement(TablePagination, {
      page: 5, total: 11, pageSize: 10, onPageChange: vi.fn(), onPageSizeChange: vi.fn(),
    }));
    expect(control("Trang 2")["aria-current"]).toBe("page");
    expect(control("Trang sau").disabled).toBe(true);
  });

  it("preserves filters when changing page and resets to page one when changing size", () => {
    renderToStaticMarkup(createElement(Pagination, { page: 3, total: 100, size: 10 }));
    (control("Trang 4").onClick as () => void)();
    let url = new URL(mocks.push.mock.calls[0][0], "https://erp.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: "ke toan", status: "ACTIVE", page: "4", size: "10" });
    (control("Số dòng mỗi trang").onChange as (event: unknown) => void)({ target: { value: "25" } });
    url = new URL(mocks.push.mock.calls[1][0], "https://erp.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: "ke toan", status: "ACTIVE", page: "1", size: "25" });
    expect(mocks.push.mock.calls[1][1]).toEqual({ scroll: false });
  });

  it("keeps audit tab and date filters when changing its pageSize parameter", () => {
    mocks.query = "tab=audit&from=2026-11-01&page=4&pageSize=25";
    renderToStaticMarkup(createElement(Pagination, { page: 4, total: 200, size: 25, pageSizeKey: "pageSize" }));
    (control("Số dòng mỗi trang").onChange as (event: unknown) => void)({ target: { value: "100" } });
    const url = new URL(mocks.push.mock.calls[0][0], "https://erp.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({ tab: "audit", from: "2026-11-01", page: "1", pageSize: "100" });
  });

  it("disables navigation and the selector while a route change is pending", () => {
    mocks.pending = true;
    renderToStaticMarkup(createElement(Pagination, { page: 3, total: 100, size: 10 }));
    expect(control("Trang 4").disabled).toBe(true);
    expect(control("Trang trước").disabled).toBe(true);
    expect(control("Trang sau").disabled).toBe(true);
    expect(control("Số dòng mỗi trang").disabled).toBe(true);
  });
});
