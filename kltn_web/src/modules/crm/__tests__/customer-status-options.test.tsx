import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ServiceStatus } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (original) => ({ ...await original<typeof import("react")>(), useTransition: () => [false, vi.fn()] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("../customerActions", () => ({ transitionCustomerStatusAction: vi.fn() }));

import { ServiceStatusSelect } from "../ServiceStatusSelect";

function render(value: ServiceStatus, manager = true) {
  return renderToStaticMarkup(createElement(ServiceStatusSelect, { customerId: "customer-qa", value, manager, contracts: [] }));
}

describe("customer lifecycle status options", () => {
  it("does not offer intake statuses for an active customer", () => {
    const html = render("ACTIVE");
    expect(html).not.toContain("Mới tiếp nhận");
    expect(html).not.toContain("Đang rà soát hồ sơ");
    expect(html).toContain("Tạm ngưng");
    expect(html).toContain("Ngưng dịch vụ");
    expect(html).toContain("Giải thể");
  });

  it.each(["LEAD", "REVIEWING"] as const)("preserves activation from %s", (value) => {
    expect(render(value)).toContain("Đang hoạt động");
  });

  it("preserves pause extensions and reactivation without offering intake statuses", () => {
    const html = render("PAUSED");
    expect(html).toContain("Gia hạn tạm ngưng");
    expect(html).toContain("Đang hoạt động");
    expect(html).not.toContain("Mới tiếp nhận");
    expect(html).not.toContain("Đang rà soát hồ sơ");
  });

  it("preserves reactivation after stopping and leaves dissolution terminal", () => {
    expect(render("CHURNED")).toContain("Đang hoạt động");
    expect(render("CHURNED")).not.toContain("Mới tiếp nhận");
    expect(render("DISSOLVED")).toBe("");
  });

  it("does not expose management transitions to an editor without management access", () => {
    expect(render("ACTIVE", false)).toBe("");
    expect(render("PAUSED", false)).toBe("");
    expect(render("CHURNED", false)).toBe("");
  });
});
