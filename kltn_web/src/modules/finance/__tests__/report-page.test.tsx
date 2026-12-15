import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), permission: vi.fn(), summary: vi.fn(), query: vi.fn() }));
vi.mock("@/lib/actor", () => ({ requireActor: mocks.actor }));
vi.mock("@/lib/rbac", () => ({ requirePermission: mocks.permission }));
vi.mock("../actions", () => ({ getFinanceMonthSummaryAction: mocks.summary }));
vi.mock("@/components/shell/DashboardQuerySession", () => ({ useDashboardQuery: mocks.query }));
vi.mock("@/app/(dashboard)/finance/components/FinancePeriodFilter", () => ({
  FinancePeriodFilter: ({ period }: { period: string }) => createElement("div", { "data-control-period": period }),
}));
vi.mock("@/app/(dashboard)/finance/components/TabSwitcher", () => ({
  TabSwitcher: ({ period }: { period: string }) => createElement("div", { "data-tab-period": period }),
}));
vi.mock("@/app/(dashboard)/finance/components/DunningTriggerButton", () => ({ DunningTriggerButton: () => createElement("button", {}, "Quét nhắc nợ") }));
import FinancePage from "@/app/(dashboard)/finance/page";

describe("shared period wiring in the finance page", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.actor.mockResolvedValue({ userId: "manager", role: "CEO" });
    mocks.permission.mockResolvedValue(undefined);
    const amounts = { total: 1_000_000n, enterprise: 1_000_000n, household: 0n, review: 0n };
    const data = { receivables: amounts, income: amounts, overdue: amounts, prepaid: amounts };
    mocks.summary.mockResolvedValue({ success: true, data });
    mocks.query.mockReturnValue({ data });
  });
  it("renders the cached summary for the selected month and loads that month when refreshed", async () => {
    const page = await FinancePage({ searchParams: Promise.resolve({ period: "2026-09" }) });
    const html = renderToStaticMarkup(page);
    expect(mocks.permission).toHaveBeenCalledWith("manager", "CEO", "finance.view");
    expect(mocks.query).toHaveBeenCalledWith("finance", "summary:2026-09", expect.any(Function));
    expect(mocks.summary).not.toHaveBeenCalled();
    await mocks.query.mock.calls[0][2]();
    expect(mocks.summary).toHaveBeenCalledWith("2026-09");
    expect(html.match(/09\/2026/g)).toHaveLength(4);
    expect(html).toContain('data-control-period="2026-09"');
    expect(html).toContain('data-tab-period="2026-09"');
    expect(html).not.toContain("Thực thu tháng này");
  });
  it("does not query financial data when permission is denied", async () => {
    mocks.permission.mockRejectedValue(new Error("Không có quyền"));
    await expect(FinancePage({ searchParams: Promise.resolve({ period: "2026-09" }) })).rejects.toThrow("Không có quyền");
    expect(mocks.summary).not.toHaveBeenCalled();
    expect(mocks.query).not.toHaveBeenCalled();
  });
  it("shows missing history rather than fabricating a prepaid amount", async () => {
    const amounts = { total: 0n, enterprise: 0n, household: 0n, review: 0n };
    mocks.query.mockReturnValue({ data: { receivables: amounts, income: amounts, overdue: amounts, prepaid: { ...amounts, total: null, enterprise: null } } });
    const html = renderToStaticMarkup(await FinancePage({ searchParams: Promise.resolve({ period: "2026-09" }) }));
    expect(html).toContain("Chưa đủ lịch sử");
    expect(html).toContain("cần đối soát");
  });
});
