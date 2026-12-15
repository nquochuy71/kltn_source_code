import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConversionQuoteSummary } from "../components/ConversionQuoteSummary";
import type { ConversionQuote } from "../lib/conversion-quote";

const quote: ConversionQuote = {
  quoteHash: "a".repeat(64), updatedAt: "2026-11-23T00:00:00.000Z", issue: null,
  items: [{ id: "qa-item", serviceCatalogId: "qa-catalog", name: "Dịch vụ QA đã lưu", quantity: 2,
    unitPrice: 1000000, amount: 2000000, billingCycle: "QUY", scopeIncluded: "QA scope",
    scopeExcluded: "", applicablePeriod: "", documentVolume: "" }],
  vatPercent: 10, discountPercent: 5, subtotal: 2000000, discountAmount: 100000,
  vatAmount: 190000, grandTotal: 2090000, paymentTerms: "Thanh toán đầu kỳ",
};

describe("conversion quote review", () => {
  it("shows the saved service, quantity, cycle, discount and VAT without editing or deleting controls", () => {
    const html = renderToStaticMarkup(createElement(ConversionQuoteSummary, { quote }));
    expect(html).toContain("Dịch vụ QA đã lưu");
    expect(html).toContain("Hàng quý (3 tháng/lần)");
    expect(html).toMatch(/>2<\/td>/);
    expect(html).toContain("Chiết khấu (5%)");
    expect(html).toContain("VAT (10%)");
    expect(html).toContain("2.090.000");
    expect(html).toContain("Thanh toán đầu kỳ");
    expect(html).not.toMatch(/<(input|select|button|textarea)\b/);
  });

  it("directs an empty quote back to the quotation tab instead of promising a missing service picker", () => {
    const issue = "Báo giá chưa có dịch vụ. Hãy quay lại tab Báo giá để bổ sung và lưu trước khi bàn giao.";
    const html = renderToStaticMarkup(createElement(ConversionQuoteSummary, { quote: { ...quote, items: [], issue } }));
    expect(html).toContain(issue);
    expect(html).not.toContain("chọn dịch vụ bên dưới");
  });

  it("keeps an unlinked saved service visible and explains why handover is blocked", () => {
    const issue = "Dịch vụ chưa liên kết danh mục. Hãy kiểm tra trong tab Báo giá.";
    const html = renderToStaticMarkup(createElement(ConversionQuoteSummary, { quote: { ...quote, issue } }));
    expect(html).toContain("Dịch vụ QA đã lưu");
    expect(html).toContain('role="alert"');
    expect(html).toContain(issue);
  });
});
