import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { parseForm } from "@/lib/form";
import { ValidationError } from "@/lib/errors";
import { contractSchema } from "../schema";
import { contractActivationBlockReason } from "../activation";
import { contractCompletionWarning, contractDateErrors } from "../date-validation";

vi.mock("react", async (original) => ({ ...await original<typeof import("react")>(), useTransition: () => [false, vi.fn()] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("../actions", () => ({ saveContractAction: vi.fn(), generateDocAction: vi.fn(), updateContractNoteAction: vi.fn(), getAddendumBaseAction: vi.fn(), uploadContractFilesAction: vi.fn() }));
import { ContractForm } from "../ContractForm";

const recurring = {
  customerId: "date-validation-fixture", docType: "HOP_DONG", contractType: "DINH_KY",
  customerRep: "Người đại diện thử nghiệm", signedAt: "2026-11-24",
  items: [{ name: "Dịch vụ thử nghiệm", unit: "Tháng", period: "1", unitPrice: "0" }],
  effectiveAt: "2026-11-24", serviceStartAt: "2026-11-01", expireAt: "2028-11-30", serviceEndAt: "2028-11-30",
};

describe("contract dates before saving", () => {
  it("rejects the reported recurring dates at the form parsing boundary with a field-specific error", () => {
    const data = { ...recurring, serviceEndAt: "2026-11-23" };
    const fd = new FormData();
    Object.entries(data).forEach(([key, value]) => fd.set(key, typeof value === "string" ? value : JSON.stringify(value)));
    let failure: unknown;
    try { parseForm(fd, contractSchema); } catch (error) { failure = error; }
    expect(failure).toBeInstanceOf(ValidationError);
    expect((failure as ValidationError).fieldErrors?.serviceEndAt).toContain("24/11/2026");
  });

  it("uses the same date error for save and activation", () => {
    const data = { ...recurring, serviceStartAt: "2026-12-01", serviceEndAt: "2026-11-30" };
    const dateFields = ["effectiveAt", "expireAt", "serviceStartAt", "serviceEndAt"] as const;
    const dates = Object.fromEntries(dateFields.map((field) => [field, new Date(data[field])])) as Record<typeof dateFields[number], Date>;
    expect(contractActivationBlockReason({ ...data, ...dates, terminationDate: null, addendumContent: null }, new Date("2026-11-24")))
      .toBe(contractDateErrors(data).serviceEndAt);
  });

  it("allows a complete agreement and reports missing expiry and completion dates before saving", () => {
    expect(contractSchema.safeParse(recurring).success).toBe(true);
    const result = contractSchema.safeParse({ ...recurring, expireAt: "", serviceEndAt: "" });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues.map((issue) => issue.path[0])).toEqual(["expireAt", "serviceEndAt"]);
  });

  it("requires the service period for recurring contracts and a price for each service", () => {
    expect(contractSchema.safeParse({ ...recurring, serviceStartAt: "" }).success).toBe(false);
    expect(contractSchema.safeParse({ ...recurring, contractType: "VU_VIEC", serviceStartAt: "" }).success).toBe(true);
    expect(contractSchema.safeParse({ ...recurring, items: [] }).success).toBe(false);
    expect(contractSchema.safeParse({ ...recurring, items: [{ name: "Dịch vụ", unitPrice: "" }] }).success).toBe(false);
  });

  it("marks the main contract deadline fields as required in the form", () => {
    const html = renderToStaticMarkup(createElement(ContractForm, { customers: [] }));
    for (const field of ["signedAt", "effectiveAt", "expireAt", "serviceEndAt"]) {
      expect(html.match(new RegExp(`<input[^>]*-${field}"[^>]*>`))?.[0]).toContain('required=""');
      expect(html).toMatch(new RegExp(`<label[^>]*-${field}"[^>]*>[^<]+<span[^>]*text-red-600[^>]*>\\*</span>`));
    }
  });

  it("prefills missing draft dates without replacing a saved effective date", () => {
    const today = "2026-12-13";
    const newDraft = renderToStaticMarkup(createElement(ContractForm, { customers: [], defaultDraftDate: today }));
    expect(newDraft.match(/<input[^>]*-signedAt"[^>]*>/)?.[0]).toContain('value="13/12/2026"');
    expect(newDraft.match(/<input[^>]*-effectiveAt"[^>]*>/)?.[0]).toContain('value="13/12/2026"');

    const existing = { id: "draft", status: "DRAFT", signedAt: "", effectiveAt: "2027-01-01" };
    const existingDraft = renderToStaticMarkup(createElement(ContractForm, { customers: [], initial: existing, defaultDraftDate: today }));
    expect(existingDraft.match(/<input[^>]*-signedAt"[^>]*>/)?.[0]).toContain('value="13/12/2026"');
    expect(existingDraft.match(/<input[^>]*-effectiveAt"[^>]*>/)?.[0]).toContain('value="01/01/2027"');

    const readOnly = renderToStaticMarkup(createElement(ContractForm, { customers: [], initial: existing, locked: true }));
    expect(readOnly.match(/<input[^>]*-signedAt"[^>]*>/)?.[0]).toContain('value=""');
  });

  it.each([
    [{ expireAt: "2026-11-23" }, "expireAt"],
    [{ serviceEndAt: "2026-11-23" }, "serviceEndAt"],
    [{ serviceStartAt: "2029-01-01" }, "serviceEndAt"],
  ])("rejects reversed dates %j", (override, field) => {
    const result = contractSchema.safeParse({ ...recurring, ...override });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues.some((issue) => issue.path[0] === field)).toBe(true);
  });

  it.each(["DINH_KY", "VU_VIEC"])("allows %s completion before, on, or after expiry and warns only after it", (contractType) => {
    for (const serviceEndAt of ["2026-11-24", "2026-11-30", "2028-11-30", "2028-12-01"]) {
      const data = { ...recurring, contractType, serviceEndAt };
      expect(contractSchema.safeParse(data).success).toBe(true);
      expect(contractDateErrors(data)).toEqual({});
      if (serviceEndAt > data.expireAt) expect(contractCompletionWarning(data)).toContain("30/11/2028");
      else expect(contractCompletionWarning(data)).toBeNull();
    }
  });

  it("reports the latest start constraint immediately, while allowing completion on that date", () => {
    const data = { ...recurring, serviceStartAt: "2026-12-01", serviceEndAt: "2026-11-01" };
    expect(contractDateErrors(data).serviceEndAt).toContain("01/12/2026");
    expect(contractSchema.safeParse({ ...data, serviceEndAt: "2026-12-01" }).success).toBe(true);
    expect(contractCompletionWarning({ ...data, expireAt: "2026-11-30" })).toBeNull();
  });

  it("ignores a hidden recurring start period when switching to a one-off contract", () => {
    expect(contractSchema.safeParse({ ...recurring, contractType: "VU_VIEC",
      serviceStartAt: "2029-01-01", serviceEndAt: "2026-11-30" }).success).toBe(true);
  });

  it("allows addenda to end before the parent contract, including an inherited end date", () => {
    const data = { ...recurring, docType: "PHU_LUC", parentContractId: "parent", serviceStartAt: "", serviceEndAt: "2026-12-31" };
    const appendix = { ...data, addendumContent: "Điều chỉnh phạm vi", customerRep: null, expireAt: "", items: [] };
    expect(contractSchema.safeParse(appendix).success).toBe(true);
    expect(contractSchema.safeParse({ ...appendix, serviceEndAt: "" }).success).toBe(true);
    expect(contractSchema.safeParse({ ...appendix, addendumContent: "" }).success).toBe(false);
  });

  it("compares Vietnam business dates rather than timestamps", () => {
    expect(contractDateErrors({ ...recurring, effectiveAt: new Date("2026-11-24T16:00:00Z"),
      expireAt: new Date("2026-11-23T17:00:00Z"), serviceEndAt: "2026-11-24" })).toEqual({});
  });

  it("shows the existing invalid dates under the input without waiting for activation", () => {
    const html = renderToStaticMarkup(createElement(ContractForm, {
      customers: [], initial: { ...recurring, id: "draft", serviceEndAt: "2026-11-23" },
    }));
    expect(html).toContain(contractDateErrors({ ...recurring, serviceEndAt: "2026-11-23" }).serviceEndAt);
    expect(html).toMatch(/<input[^>]*aria-invalid="true"[^>]*aria-describedby="[^"]*serviceEndAt-error"/);
  });

  it("labels the planned deadline and shows a non-blocking warning beyond expiry", () => {
    const initial = { ...recurring, id: "draft", serviceEndAt: "2028-12-01" };
    const html = renderToStaticMarkup(createElement(ContractForm, { customers: [], initial }));
    expect(html).toContain("Hạn hoàn thành dịch vụ");
    expect(html).toContain(contractCompletionWarning(initial));
    expect(html).toMatch(/role="status"[^>]*text-amber-700/);
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).toMatch(/aria-describedby="[^"]*completion-warning"/);
    const beforeExpiry = renderToStaticMarkup(createElement(ContractForm, {
      customers: [], initial: { ...initial, serviceEndAt: "2026-11-30" },
    }));
    expect(beforeExpiry).not.toContain("Hạn hoàn thành vượt");
    expect(beforeExpiry).not.toContain('aria-invalid="true"');
  });
});
