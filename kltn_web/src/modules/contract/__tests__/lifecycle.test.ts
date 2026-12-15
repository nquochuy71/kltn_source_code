import { describe, expect, it } from "vitest";
import { addContractMonths, contractDate, effectiveContractDocuments, renewalTerm, selectEffectiveAddenda, type EffectiveDocument } from "../lifecycle";

const doc: EffectiveDocument = { status: "ACTIVE", deletedAt: null, docType: "PHU_LUC", effectiveAt: new Date("2026-06-01"), serviceStartAt: null, signedAt: null, expireAt: null, serviceEndAt: null, terminationDate: null, accumulateToParent: false };

describe("effective contract snapshots", () => {
  it("keeps independent contracts and switches the replacement only on its effective day", () => {
    const parent = { ...doc, id: "a", parentContractId: null, docType: "HOP_DONG" };
    const other = { ...parent, id: "b" };
    const replacement = { ...doc, id: "r", parentContractId: "a", effectiveAt: new Date("2026-09-01") };
    expect(effectiveContractDocuments([parent, other, replacement], new Date("2026-08-31"))).toEqual([parent, other]);
    expect(effectiveContractDocuments([parent, other, replacement], new Date("2026-09-01"))).toEqual([replacement, other]);
    expect(effectiveContractDocuments([other, replacement], new Date("2026-09-01"))).toEqual([other]);
  });

  it("uses the latest effective full base and keeps additions separate", () => {
    const latest = { ...doc, effectiveAt: new Date("2026-09-01") };
    const extra = { ...doc, accumulateToParent: true };
    const result = selectEffectiveAddenda([doc, latest, extra,
      { ...doc, status: "DRAFT" }, { ...doc, status: "TERMINATED" },
      { ...doc, effectiveAt: new Date("2027-01-01") },
      { ...doc, expireAt: new Date("2026-08-31") },
      { ...doc, deletedAt: new Date() },
    ], new Date("2026-10-01"));
    expect(result.replacement).toBe(latest);
    expect(result.additions).toEqual([extra]);
  });
  it("honors the later service/effective start and inclusive ending business date", () => {
    const deferred = { ...doc, serviceStartAt: new Date("2026-10-01") };
    expect(selectEffectiveAddenda([deferred], new Date("2026-09-30")).replacement).toBeNull();
    const ending = { ...doc, serviceEndAt: new Date("2026-09-30") };
    expect(selectEffectiveAddenda([ending], new Date("2026-09-30T16:59:59Z")).replacement).toBe(ending);
    expect(selectEffectiveAddenda([ending], new Date("2026-09-30T17:00:00Z")).replacement).toBeNull();
  });
  it("rejects ambiguous replacements instead of selecting by insertion order", () => {
    expect(() => selectEffectiveAddenda([doc, { ...doc }], new Date("2026-10-01"))).toThrow("cùng ngày");
  });
});

describe("renewal date boundaries", () => {
  it("starts the next day and creates an inclusive twelve month term", () => {
    const term = renewalTerm({ expireAt: new Date("2026-12-31"), serviceEndAt: null, terminationDate: null });
    expect(contractDate(term.start)).toBe("2027-01-01");
    expect(contractDate(term.end)).toBe("2027-12-31");
  });
  it("clamps month ends and leap years without rolling into March", () => {
    expect(addContractMonths(new Date("2024-02-29"), 12).toISOString()).toContain("2025-02-28");
    expect(addContractMonths(new Date("2026-01-31"), 1).toISOString()).toContain("2026-02-28");
  });
  it("requires an explicit end and uses the earliest termination boundary", () => {
    expect(() => renewalTerm({ expireAt: null, serviceEndAt: null, terminationDate: null })).toThrow("ngày kết thúc");
    expect(contractDate(renewalTerm({ expireAt: new Date("2026-12-31"), serviceEndAt: new Date("2026-11-30"), terminationDate: null }).start)).toBe("2026-12-01");
  });
});
