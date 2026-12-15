import fs from "node:fs";
import path from "node:path";
import PizZip from "pizzip";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { renderContractDocx, buildContractDocxData } from "@/lib/contract/docx";
import { SAMPLE_CONTRACT } from "@/lib/doc-template/sample";

describe("unified contract documents", () => {
  it.each(["company", "hkd", "addendum", "addendum_hr"] as const)("renders every service and financial totals for %s without unresolved tags", (templateKind) => {
    const buffer = renderContractDocx({ ...SAMPLE_CONTRACT, templateKind });
    const xml = new PizZip(buffer).file("word/document.xml")!.asText();
    expect(xml).not.toContain("{{");
    expect(xml).not.toContain("undefined");
    for (const item of SAMPLE_CONTRACT.items) expect(xml).toContain(item.name);
    expect(xml).toContain("10.800.000");
  });
  it("renders one-off service fiscal years and the handover deadline", () => {
    const buffer = renderContractDocx({ ...SAMPLE_CONTRACT, templateKind: "oneoff",
      serviceEndAt: new Date("2026-03-31"), items: SAMPLE_CONTRACT.items.map((item) => ({ ...item, applicablePeriod: "2025" })) });
    const xml = new PizZip(buffer).file("word/document.xml")!.asText();
    expect(xml).toContain("niên độ 2025");
    expect(xml).toContain("31/03/2026");
    expect(xml).not.toContain("{service_deadline}");
  });
  it("keeps aliases and exposes a distinct purpose for supplemental services", () => {
    const data = buildContractDocxData({ ...SAMPLE_CONTRACT, templateKind: "addendum", accumulateToParent: true });
    expect(data.ref_contract_no).toBe(data.ref_contract_number);
    expect(data.addendum_content).toBe(data.modified_content);
    expect(data.addendum_purpose).toContain("Bổ sung dịch vụ");
    expect(data.grand_total).toBe("10.800.000");
  });
  it("shows the quotation discount in the exported agreement without changing unit prices", () => {
    const input = { ...SAMPLE_CONTRACT, discountPercent: 5, netFee: 9500000n, vatFee: 760000n, grossFee: 10260000n };
    const data = buildContractDocxData(input);
    expect(data.payment_terms).toContain("Chiết khấu thương mại 5%");
    expect(data.total_before_vat).toBe("9.500.000");
    expect(data.grand_total).toBe("10.260.000");
    const xml = new PizZip(renderContractDocx(input)).file("word/document.xml")!.asText();
    expect(xml).toContain("Chiết khấu thương mại 5%");
    expect(xml).toContain("10.260.000");
  });
  it("leaves the quote template intact and removes the three redundant contract assets", () => {
    expect(fs.existsSync(path.join(process.cwd(), "public/templates/quote_template.docx"))).toBe(true);
    for (const name of ["contract-company.docx", "contract-hkd.docx", "contract-addendum_hr.docx"]) {
      expect(fs.existsSync(path.join(process.cwd(), "public/templates", name))).toBe(false);
    }
  });
});
