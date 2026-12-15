import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (original) => ({ ...await original<typeof import("react")>(), useTransition: () => [false, vi.fn()] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("../customerActions", () => ({
  updateCustomerServiceStatusAction: vi.fn(), activateCustomerAndServicesAction: vi.fn(), syncCustomerServicesFromContractsAction: vi.fn(),
}));
vi.mock("@/modules/ops/actions", () => ({ generateTasksForServiceAction: vi.fn() }));
vi.mock("@/components/ui/UserProfilePopover", () => ({ UserProfilePopover: () => null }));

import { CustomerServicesSection, type CustomerServiceItemData } from "../CustomerServicesSection";

function service(overrides: Partial<CustomerServiceItemData> = {}): CustomerServiceItemData {
  return {
    id: "service-qa", customerId: "customer-qa", billingCycle: "THANG", workFrequency: null,
    active: false, status: "PENDING", statusReason: null, activationBlockedReason: null,
    statusEffectiveAt: null, startDate: null, endDate: null, negotiatedPrice: null, note: null,
    serviceCatalog: { id: "catalog-qa", code: "QA", name: "QA service", category: "QA" },
    contractLinks: [], ...overrides,
  };
}

function render(services: CustomerServiceItemData[], canManage = true) {
  return renderToStaticMarkup(createElement(CustomerServicesSection, {
    customerId: "customer-qa", customerName: "Customer QA", customerStatus: "REVIEWING", services, canManage,
  }));
}

describe("customer service activation visibility", () => {
  it("hides row and bulk activation when the backend reports missing contract coverage", () => {
    const html = render([service({ activationBlockedReason: "Missing effective contract" })]);
    expect(html).not.toContain('title="Kích hoạt dịch vụ"');
    expect(html).not.toContain("Kích hoạt toàn bộ dịch vụ");
    expect(html).toContain("Kết thúc");
  });

  it("offers activation when the backend confirms coverage", () => {
    const html = render([service()]);
    expect(html).toContain('title="Kích hoạt dịch vụ"');
    expect(html).toContain("Kích hoạt toàn bộ dịch vụ");
  });

  it("allows only the covered row and hides the bulk action in a mixed list", () => {
    const html = render([service(), service({ id: "uncovered", activationBlockedReason: "Expired contract" })]);
    expect(html.match(/title="Kích hoạt dịch vụ"/g)).toHaveLength(1);
    expect(html).not.toContain("Kích hoạt toàn bộ dịch vụ");
  });

  it("does not offer activation when eligibility data is missing", () => {
    const html = render([service({ activationBlockedReason: undefined })]);
    expect(html).not.toContain('title="Kích hoạt dịch vụ"');
    expect(html).not.toContain("Kích hoạt toàn bộ dịch vụ");
  });

  it("keeps management actions hidden from read-only users even for a covered service", () => {
    const html = render([service()], false);
    expect(html).not.toContain('title="Kích hoạt dịch vụ"');
    expect(html).not.toContain("Kích hoạt toàn bộ dịch vụ");
  });
});
