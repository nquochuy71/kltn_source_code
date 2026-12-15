import { beforeEach, describe, expect, it, vi } from "vitest";

const { redirect } = vi.hoisted(() => ({ redirect: vi.fn((url: string): never => { throw new Error(url); }) }));
vi.mock("next/navigation", () => ({ redirect }));
import LegacyQuoteBuilderPage from "@/app/(dashboard)/sales/quote-builder/page";

beforeEach(() => vi.clearAllMocks());

describe("legacy quote bookmarks", () => {
  it("opens the quote tab on the existing opportunity page", async () => {
    await expect(LegacyQuoteBuilderPage({ searchParams: Promise.resolve({ leadId: "lead-qa" }) }))
      .rejects.toThrow("/sales/lead-qa?tab=quote");
    expect(redirect).toHaveBeenCalledWith("/sales/lead-qa?tab=quote");
  });
  it("returns to the list when there is no opportunity id", async () => {
    await expect(LegacyQuoteBuilderPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("/sales");
  });
});
