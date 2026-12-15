import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { InvoiceStatus } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { InvoiceStatusBar } from "@/app/(dashboard)/finance/components/InvoiceStatusBar";

describe("invoice lifecycle status bar", () => {
  it.each<[InvoiceStatus, string]>([
    ["DRAFT", "Nháp"],
    ["POSTED", "Đã vào sổ"],
  ])("separates posting from payment for %s without allowing transitions", (status, current) => {
    const html = renderToStaticMarkup(createElement(InvoiceStatusBar, { status }));
    const active = html.match(/<li aria-current="step"[^>]*>(.*?)<\/li>/)?.[1];
    expect(active).toContain(current);
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Trạng thái công nợ nội bộ"');
    expect(html).toContain('aria-live="polite"');
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<a ");
    expect(html).toContain("<svg");
    expect(html.match(/<li /g)).toHaveLength(2);
    expect(html).not.toContain("Thanh toán một phần");
    expect(html).not.toContain("Đã thanh toán");
    expect(html).not.toContain("Quá hạn");
  });
});
