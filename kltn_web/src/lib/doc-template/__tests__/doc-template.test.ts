import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
import {
  TEMPLATES,
  templateByKey,
  templatesForOwner,
  allowedTags,
} from "../catalog";
import { isDocxBuffer, extractPlaceholders } from "../scan";
import { validateTemplate, suggestTag, editDistance } from "../validate";
import { staticTemplateBuffer, resolveTemplateBuffer } from "../store";
import { renderCheck } from "../render-check";

describe("doc-template module", () => {
  describe("catalog", () => {
    it("exposes exactly three canonical templates while retaining legacy lookup aliases", () => {
      const contractTemplates = templatesForOwner("contract");
      expect(contractTemplates).toHaveLength(3);
      const keys = contractTemplates.map((t) => t.key);
      expect(keys).toContain("company");
      expect(keys).toContain("oneoff");
      expect(keys).not.toContain("hkd");
      expect(keys).toContain("addendum");
      expect(keys).not.toContain("addendum_hr");
      expect(templateByKey("hkd")).toBe(templateByKey("company"));
      expect(templateByKey("addendum_hr")).toBe(templateByKey("addendum"));
    });

    it("should have all static template files existing and readable in public/templates", () => {
      for (const t of TEMPLATES) {
        const buf = staticTemplateBuffer(t);
        expect(buf).toBeInstanceOf(Buffer);
        expect(buf.length).toBeGreaterThan(1000);
        expect(isDocxBuffer(buf)).toBe(true);
      }
    });

    it("should retrieve template by key correctly", () => {
      const company = templateByKey("company");
      expect(company).toBeDefined();
      expect(company?.staticFile).toBe("contract.docx");
      expect(company?.required).toContain("contract_number");
    });
  });

  describe("scan & validate", () => {
    it("blocks missing quote fields and allows a quote without bank details", () => {
      const quote = templateByKey("quote")!;
      const scan = { tags: ["quote_no", "quote_date", "client_name", "total_amount"], sections: ["items"], unbalanced: [], braceMismatch: false };
      expect(validateTemplate(scan, quote).blocked).toBe(false);
      expect(validateTemplate({ ...scan, sections: [], tags: [...scan.tags, "items"] }, quote).missingRequired).toEqual(["items"]);
      expect(validateTemplate({ ...scan, tags: scan.tags.slice(1) }, quote).blocked).toBe(true);
      expect(suggestTag("ten_khach_hang", allowedTags(quote))).toBe("client_name");
    });
    it("should identify valid docx buffer vs invalid buffer", () => {
      expect(isDocxBuffer(Buffer.from("not a zip"))).toBe(false);
      const companyBuf = staticTemplateBuffer(templateByKey("company")!);
      expect(isDocxBuffer(companyBuf)).toBe(true);
    });

    it("should extract placeholders from real template", () => {
      const company = templateByKey("company")!;
      const buf = staticTemplateBuffer(company);
      const scan = extractPlaceholders(buf);

      expect(scan.tags.length).toBeGreaterThan(5);
      expect(scan.tags).toContain("contract_number");
      expect(scan.tags).toContain("party_a_name");
      expect(scan.sections).toContain("services");
      expect(scan.unbalanced).toHaveLength(0);
      expect(scan.braceMismatch).toBe(false);
    });

    it("should validate real templates successfully without blockers", () => {
      for (const t of TEMPLATES) {
        const buf = staticTemplateBuffer(t);
        const scan = extractPlaceholders(buf);
        const res = validateTemplate(scan, t);
        expect(res.blocked).toBe(false);
        expect(res.structural).toHaveLength(0);
        expect(res.unknown).toHaveLength(0);
      }
    });

    it("should suggest correct tag alias when user types Vietnamese tag name", () => {
      const allowed = allowedTags(templateByKey("company")!);
      expect(suggestTag("so_hop_dong", allowed)).toBe("contract_number");
      expect(suggestTag("ten_khach_hang", allowed)).toBe("party_a_name");
      expect(suggestTag("tong_cong", allowed)).toBe("grand_total");
    });

    it("should calculate Levenshtein distance accurately", () => {
      expect(editDistance("contract_number", "contract_number")).toBe(0);
      expect(editDistance("contrac_number", "contract_number")).toBe(1);
    });
  });

  describe("render-check", () => {
    it("should pass render check on both default templates with sample data", () => {
      for (const t of TEMPLATES) {
        const buf = staticTemplateBuffer(t);
        const check = renderCheck(t, buf);
        expect(check.ok).toBe(true);
      }
    });
  });

  describe("store fallback", () => {
    it("should fallback to static template buffer when no custom setting is saved", async () => {
      const buf = await resolveTemplateBuffer("company");
      expect(buf).toBeInstanceOf(Buffer);
      expect(buf.length).toBeGreaterThan(1000);
    });

    it("should throw error for unknown template key", async () => {
      await expect(resolveTemplateBuffer("non_existing_key")).rejects.toThrow();
    });
  });
});
