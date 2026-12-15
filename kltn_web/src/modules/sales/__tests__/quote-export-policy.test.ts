import { readFileSync } from "node:fs";
import Docxtemplater from "docxtemplater";
import PizZip from "pizzip";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findLead: vi.fn(), access: vi.fn(), audit: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("../access", () => ({ requireLeadAccess: mocks.access }));
vi.mock("@/lib/audit", () => ({ auditBestEffort: mocks.audit }));
vi.mock("@/lib/db", () => ({ prisma: {
  lead: { findUnique: mocks.findLead }, companyProfile: { findFirst: async () => null },
  bankAccount: { findFirst: async () => null },
} }));
vi.mock("@/lib/doc-template/store", () => ({
  resolveTemplateBuffer: async () => readFileSync("public/templates/quote_template.docx"),
  staticTemplateBuffer: () => readFileSync("public/templates/quote_template.docx"),
}));

import { exportQuoteDocx } from "../quote-render";

const input = {
  title: "QA quote", date: "2026-11-22", terms: "Unsaved terms",
  transfer: { content: "" }, draft: {
    vatPercent: 0, discountPercent: 50,
    items: [{ serviceName: "Unsaved service", quantity: 1, unitPrice: 999, billingType: "ONEOFF", note: "Unsaved note" }],
  },
};
function savedLead(status = "WON") {
  return { id: "lead-qa", status, companyName: "QA company", assignee: null, linkedCustomer: null,
    vatPercent: 10, discountPercent: 0, paymentTerms: "Saved terms",
    items: [
      { serviceName: "Saved service", quantity: 2, unitPrice: 100n, amount: 200n, billingType: "ONEOFF", note: "Saved note", status: "ACTIVE" },
      { serviceName: "Removed service", quantity: 1, unitPrice: 500n, amount: 500n, billingType: "ONEOFF", note: "", status: "REMOVED" },
    ],
  };
}
async function exportText(options?: typeof input) {
  const result = await exportQuoteDocx({ id: "actor-qa", role: "SALES" }, "lead-qa", options);
  expect(result.success).toBe(true);
  if (!result.base64) throw new Error(result.error);
  return new Docxtemplater(new PizZip(Buffer.from(result.base64, "base64"))).getFullText();
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.findLead.mockResolvedValue(savedLead());
  mocks.access.mockResolvedValue(undefined);
  mocks.audit.mockResolvedValue(undefined);
});

describe("exporting a won quote", () => {
  it("ignores unsaved service/pricing/tax/discount/terms, even when supplied directly", async () => {
    const text = await exportText(input);
    expect(text).toContain("Saved service");
    expect(text).toContain("Saved terms");
    expect(text).toContain("Saved note");
    expect(text).toContain("220");
    expect(text).not.toMatch(/Unsaved|Removed service|999/);
  });

  it("still exports a saved won quote without a client draft", async () => {
    const text = await exportText();
    expect(text).toContain("Saved service");
    expect(text).toContain("Saved terms");
  });

  it.each(["NEW", "QUOTED", "WAITING_SIGN"])("preserves draft export for %s", async (status) => {
    mocks.findLead.mockResolvedValue(savedLead(status));
    const text = await exportText(input);
    expect(text).toContain("Unsaved service");
    expect(text).toContain("Unsaved terms");
    expect(text).not.toContain("Saved service");
  });

  it("exports only persisted values when sharing an open quote", async () => {
    mocks.findLead.mockResolvedValue({ ...savedLead("NEW"), paymentTerms: "" });
    const result = await exportQuoteDocx({ id: "actor-qa", role: "SALES" }, "lead-qa", input, true);
    expect(result.success).toBe(true);
    if (!result.base64) throw new Error(result.error);
    const text = new Docxtemplater(new PizZip(Buffer.from(result.base64, "base64"))).getFullText();
    expect(text).toContain("Saved service");
    expect(text).not.toMatch(/Unsaved|Removed service/);
  });
});
