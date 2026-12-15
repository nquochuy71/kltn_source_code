import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../actions", () => ({ updateLeadAction: vi.fn(), deleteLeadAction: vi.fn(), getCustomersDropdownAction: vi.fn(),
  getLeadActivityLogsAction: vi.fn(), lookupTaxPayerAction: vi.fn() }));
vi.mock("../quote-actions", () => ({ getQuoteExportContextAction: vi.fn(), saveQuoteAction: vi.fn(), getLeadForQuoteAction: vi.fn() }));
vi.mock("../quote-email-actions", () => ({ prepareQuoteEmailAction: vi.fn(), sendQuoteEmailAction: vi.fn() }));
vi.mock("../components/CustomerServicesSummaryCard", () => ({ useCustomerServicesHistory: () => undefined }));
vi.mock("../components/GenerateQuoteConfirmModal", () => ({ GenerateQuoteConfirmModal: () => null }));
vi.mock("../components/QuoteItemsFormSection", () => ({ QuoteItemsFormSection: () => null }));
vi.mock("../components/CustomerTaxSuggestion", () => ({ CustomerTaxSuggestion: () => null }));
vi.mock("@/modules/crm/CustomerProfilePopover", () => ({ CustomerProfilePopover: () => null }));
vi.mock("@/components/ui/UserProfilePopover", () => ({ UserProfilePopover: () => null }));

import { LeadDetailModal } from "../components/LeadDetailModal";
import { SalesTableView } from "../components/SalesTableView";
import type { SerializedLead } from "../components/LeadCard";

const lead: SerializedLead = {
  id: "lead-qa", title: "QA opportunity", customerType: "DOANH_NGHIEP", companyName: "QA company",
  taxCode: null, identityCard: null, contactName: "QA contact", contactPhone: "0900000000", contactEmail: null,
  value: 110, status: "NEW", source: "QA", note: null, linkedCustomerId: null, linkedCustomer: null,
  assignee: null, createdAt: new Date("2026-11-22T01:00:00Z"), items: [],
};

describe("opportunity detail page presentation", () => {
  it("renders the full form and tabs in the page without an overlay or drawer", () => {
    const html = renderToStaticMarkup(createElement(LeadDetailModal, {
      presentation: "page", isOpen: true, lead, assignees: [], onClose: vi.fn(), onSuccess: vi.fn(),
    }));
    expect(html).toMatch(/<h1[^>]*>Chi tiết Cơ hội(?: Bán hàng \(Lead\))?<\/h1>/);
    expect(html).toContain('href="/sales"');
    expect(html).toContain('id="lead-detail-form"');
    expect(html).toContain("Thông tin cơ hội");
    expect(html).toContain("<span>Báo giá</span>");
    expect(html).not.toContain("1. Thông tin cơ hội");
    expect(html).not.toContain("2. Báo giá");
    expect(html).not.toContain("Dịch vụ &amp; Báo giá độc lập");
    expect(html).toContain("Chuyên môn Kế toán - Thuế");
    expect(html).toContain("Lịch sử &amp; Hoạt động");
    expect(html.indexOf("<span>Thông tin cơ hội</span>")).toBeLessThan(html.indexOf("<span>Chuyên môn Kế toán - Thuế</span>"));
    expect(html.indexOf("<span>Chuyên môn Kế toán - Thuế</span>")).toBeLessThan(html.indexOf("<span>Báo giá</span>"));
    expect(html.indexOf("<span>Báo giá</span>")).toBeLessThan(html.indexOf("<span>Lịch sử &amp; Hoạt động</span>"));
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain("right-0 top-0 h-full");
    expect(html).not.toContain("overflow-y-auto px-6 py-5");
    const buttons = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [];
    const saveButton = buttons.find((button) => button.includes("Lưu thay đổi"));
    expect(saveButton).toContain('type="submit"');
    expect(saveButton).toContain('form="lead-detail-form"');
    expect(html.indexOf(saveButton!)).toBeLessThan(html.indexOf("<span>Thông tin cơ hội</span>"));
    const deleteButton = buttons.find((button) => button.includes('aria-label="Xóa cơ hội"'));
    expect(deleteButton).toContain('title="Xóa cơ hội"');
    expect(deleteButton).toContain("lucide-trash-2");
    expect(deleteButton).not.toContain("<span>");
  });

  it("keeps closed opportunities and view-only users read-only", () => {
    const html = renderToStaticMarkup(createElement(LeadDetailModal, {
      presentation: "page", isOpen: true, lead: { ...lead, status: "WON" }, assignees: [],
      canEdit: false, canQuote: false, onClose: vi.fn(), onSuccess: vi.fn(),
    }));
    expect(html).toContain('<fieldset disabled="" class="contents">');
    expect(html).toContain("Chỉ xem");
    const exportButton = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g)?.find((button) => button.includes("Xuất DOCX"));
    expect(exportButton).toBeDefined();
    expect(exportButton?.split(">")[0]).toContain('disabled=""');
  });

  it("links the opportunity title to its own page and removes the detail action icon", () => {
    const html = renderToStaticMarkup(createElement(SalesTableView, {
      leads: [lead], assignees: [], onOpenDetails: vi.fn(), onConvertLead: vi.fn(),
    }));
    expect(html).toMatch(/<a[^>]*href="\/sales\/lead-qa"[^>]*><span[^>]*>QA opportunity/);
    expect(html).not.toContain("Xem chi tiết &amp; Khảo sát");
    expect(html).not.toContain("lucide-eye");
    expect(html).not.toContain('href="/sales/lead-qa?tab=quote"');
    expect(html).not.toContain("Lập báo giá dịch vụ");
    expect(html).toContain("Chốt thành Khách hàng &amp; Hợp đồng");
  });

  it("opens the quote tab directly and keeps its save controls separate from the opportunity form", () => {
    const html = renderToStaticMarkup(createElement(LeadDetailModal, {
      presentation: "page", initialTab: "quote", isOpen: true, lead, assignees: [],
      onClose: vi.fn(), onSuccess: vi.fn(),
    }));
    expect(html).toContain('id="lead-quote-panel"');
    expect(html).not.toContain('id="lead-quote-panel" hidden');
    expect(html).toContain("Lưu báo giá");
    expect(html).toContain("Quản lý mẫu báo giá");
    expect(html).not.toContain("Lưu thay đổi");
    expect(html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g)?.find((button) => button.includes("Lưu báo giá")))
      .toContain('type="button"');
    expect(html).not.toContain('name="value"');
  });

  it("keeps the linked customer id and profile link in a compact line before the customer list loads", () => {
    const html = renderToStaticMarkup(createElement(LeadDetailModal, {
      presentation: "page", isOpen: true, lead: { ...lead, linkedCustomerId: "customer-qa",
        linkedCustomer: { id: "customer-qa", name: "QA linked customer", fileCode: "KH-QA", serviceStatus: "ACTIVE", onboardingStatus: "ACTIVE" } },
      assignees: [], onClose: vi.fn(), onSuccess: vi.fn(),
    }));
    expect(html).toContain("Khách hàng liên kết:");
    expect(html).toContain("QA linked customer");
    expect(html).toContain('href="/customers/customer-qa"');
    expect(html).toMatch(/<input[^>]*name="linkedCustomerId"[^>]*value="customer-qa"/);
    expect(html).not.toContain("Xem chi tiết khách");
    expect(html).not.toContain("Đã liên kết khách hàng. Dữ liệu pháp nhân");
    expect(html).not.toContain("Người LH:");
  });
});
