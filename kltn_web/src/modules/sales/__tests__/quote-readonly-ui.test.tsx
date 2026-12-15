import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("../quote-actions", () => ({ saveQuoteAction: vi.fn(), getQuoteExportContextAction: vi.fn() }));
vi.mock("../quote-email-actions", () => ({ prepareQuoteEmailAction: vi.fn(), sendQuoteEmailAction: vi.fn() }));
vi.mock("../components/CustomerServicesSummaryCard", () => ({ useCustomerServicesHistory: () => undefined }));
vi.mock("../components/GenerateQuoteConfirmModal", () => ({ GenerateQuoteConfirmModal: () => null }));

import { LeadQuoteTab } from "../components/LeadQuoteTab";
import type { SerializedLead } from "../components/LeadCard";

function render(status: string, canQuote = true, overrides: Partial<SerializedLead> = {}, unsavedSection?: "essential" | "tax") {
  const lead: SerializedLead = {
    id: "lead-qa", title: "QA quote", companyName: "QA company", linkedCustomerId: null,
    taxCode: null, contactName: null, contactPhone: null, contactEmail: "customer@example.com", value: 110,
    businessField: "QA services", taxPeriod: "KHONG_AP_DUNG",
    status, vatPercent: 10, discountPercent: 0, paymentTerms: "QA terms",
    customerType: "DOANH_NGHIEP", identityCard: null, source: null, note: null, assignee: null, createdAt: new Date(),
    items: [{ id: "item-qa", serviceCatalogId: null, serviceName: "QA service", quantity: 1, unitPrice: 100, amount: 100, note: "" }],
    ...overrides,
  };
  return renderToStaticMarkup(createElement(LeadQuoteTab, { lead, catalog: [], canQuote,
    items: lead.items.map((item) => ({ ...item, serviceCatalogId: undefined, note: "", billingType: item.billingType ?? "ONEOFF",
      applicablePeriod: item.applicablePeriod ?? undefined, scopeIncluded: item.scopeIncluded ?? undefined,
      scopeExcluded: item.scopeExcluded ?? undefined, documentVolume: item.documentVolume ?? undefined })),
    onItemsChange: vi.fn(), vatPercent: 10, onVatChange: vi.fn(), discountPercent: 0, onDiscountChange: vi.fn(),
    paymentTerms: "QA terms", onPaymentTermsChange: vi.fn(), onBusyChange: vi.fn(), onSaved: vi.fn(), unsavedSection,
  }));
}

describe("won quotes are read-only", () => {
  it("hides save/add/remove, disables quote inputs and retains detail/export actions", () => {
    const html = render("WON");
    expect(html).toContain("Cơ hội đã chốt");
    expect(html).not.toMatch(/<span>Lưu(?: báo giá)?<\/span>/);
    expect(html).not.toContain("Thêm một dòng");
    expect(html).not.toContain('aria-label="Xóa dòng dịch vụ 1"');
    for (const label of ["Dịch vụ dòng 1", "Số lượng dòng 1", "Chiết khấu phần trăm", "VAT phần trăm"]) {
      const control = html.match(new RegExp(`<input[^>]*aria-label="${label}"[^>]*>`))?.[0];
      expect(control, label).toContain('disabled=""');
    }
    const buttons = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [];
    expect(buttons.find((button) => button.includes("Chi tiết"))?.split(">")[0]).not.toContain('disabled=""');
    expect(buttons.find((button) => button.includes("Xuất"))?.split(">")[0]).not.toContain('disabled=""');
    expect(buttons.find((button) => button.includes("Gửi báo giá"))?.split(">")[0]).not.toContain('disabled=""');
  });

  it.each(["NEW", "QUALIFYING", "QUOTED", "WAITING_SIGN", "LOST"])("keeps quote editing available in %s", (status) => {
    const html = render(status);
    expect(html).toMatch(/<span>Lưu(?: báo giá)?<\/span>/);
    expect(html).toContain("Thêm một dòng");
    expect(html).toContain('aria-label="Xóa dòng dịch vụ 1"');
    expect(html.match(/<input[^>]*aria-label="Số lượng dòng 1"[^>]*>/)?.[0]).not.toContain('disabled=""');
  });

  it("disables editing and export without the quote permission", () => {
    const html = render("NEW", false);
    expect(html).not.toContain("Lưu báo giá");
    expect(html).not.toContain("Thêm một dòng");
    expect(html).toContain("Bạn chỉ có quyền xem báo giá");
    expect(html).not.toContain("Gửi báo giá");
    const button = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g)?.find((value) => value.includes("Xuất DOCX"));
    expect(button?.split(">")[0]).toContain('disabled=""');
  });
});

describe("sending requires completed and saved opportunity information", () => {
  function sendButton(html: string) {
    return html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g)?.find((button) => /Gửi báo giá\s*<\/button>/.test(button));
  }

  it("disables only sending when specialist information is missing", () => {
    const html = render("NEW", true, { businessField: null });
    expect(sendButton(html)?.split(">")[0]).toContain('disabled=""');
    expect(html).toContain("lĩnh vực kinh doanh");
    expect(html).toContain("Thêm một dòng");
    const save = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g)?.find((button) => button.includes("<span>Lưu báo giá</span>"));
    expect(save?.split(">")[0]).not.toContain('disabled=""');
  });

  it("enables sending after the saved specialist information is complete", () => {
    expect(sendButton(render("NEW"))?.split(">")[0]).not.toContain('disabled=""');
    expect(render("NEW")).not.toContain('id="quote-send-requirements"');
  });

  it("keeps sending disabled while edited information has not been saved", () => {
    const html = render("NEW", true, {}, "tax");
    expect(sendButton(html)?.split(">")[0]).toContain('disabled=""');
    expect(html).toContain("Hãy lưu thông tin cơ hội và chuyên môn");
  });

  it("disables sending when the recipient is absent", () => {
    const html = render("NEW", true, { contactEmail: null });
    expect(sendButton(html)?.split(">")[0]).toContain('disabled=""');
    expect(html).toContain("email khách hàng hợp lệ");
  });
});
