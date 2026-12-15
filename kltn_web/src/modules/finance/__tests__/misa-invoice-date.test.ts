import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
vi.mock("@/lib/db", () => ({ prisma: {} }));
import { assertMisaInvoiceDate, getMisaInvoiceDatePolicy, savedMisaInvoiceDate } from "../misa-invoice-date";
import { misaInvoiceDateSchema } from "../misa-invoice-date-input";

const settings = vi.fn(), exceptions = vi.fn();
const db = { timekeepingSetting: { findMany: settings }, workCalendarException: { findMany: exceptions } } as unknown as Prisma.TransactionClient;
const date = { invoiceDate: "2026-11-20" };
beforeEach(() => {
  settings.mockResolvedValue([{ effectiveDate: new Date("2026-01-01"), workingDays: ["T2", "T3", "T4", "T5", "T6"], isActive: true }]);
  exceptions.mockResolvedValue([]);
});
describe("separate tax invoice date and signing/submission deadline", () => {
  it("allows same-day or the next business day using Vietnam dates", async () => {
    expect(await assertMisaInvoiceDate(date, db, new Date("2026-11-20T16:59:00Z"))).toMatchObject({ today: "2026-11-20", deadline: "2026-11-23" });
    expect(await assertMisaInvoiceDate(date, db, new Date("2026-11-23T16:59:59Z"))).toMatchObject({ deadline: "2026-11-23" });
    await expect(assertMisaInvoiceDate(date, db, new Date("2026-11-23T17:00:00Z"))).rejects.toThrow("quá hạn");
  });
  it("does not assume a Saturday is off when the company works Saturdays", async () => {
    settings.mockResolvedValue([{ effectiveDate: new Date("2026-01-01"), workingDays: ["T2", "T3", "T4", "T5", "T6", "T7"], isActive: true }]);
    expect(await getMisaInvoiceDatePolicy(date.invoiceDate, db, new Date("2026-11-20"))).toMatchObject({ deadline: "2026-11-21" });
  });
  it("honors declared public holidays but not ad hoc company days off", async () => {
    exceptions.mockResolvedValue([{ date: "2026-11-23", type: "COMPANY_OFF", name: "Nghỉ nội bộ" }]);
    expect((await getMisaInvoiceDatePolicy(date.invoiceDate, db)).deadline).toBe("2026-11-23");
    exceptions.mockResolvedValue([{ date: "2026-11-23", type: "HOLIDAY", name: "Ngày lễ thử nghiệm" }]);
    expect((await getMisaInvoiceDatePolicy(date.invoiceDate, db)).deadline).toBe("2026-11-24");
  });
  it("rejects future/overdue dates without altering the chosen date", async () => {
    await expect(assertMisaInvoiceDate(date, db, new Date("2026-11-19"))).rejects.toThrow("tương lai");
    await expect(assertMisaInvoiceDate(date, db, new Date("2026-11-24"))).rejects.toThrow("không tự đổi ngày");
    expect(date.invoiceDate).toBe("2026-11-20");
  });
  it("fails visibly when the company has no effective working calendar", async () => {
    settings.mockResolvedValue([]);
    await expect(getMisaInvoiceDatePolicy(date.invoiceDate, db)).rejects.toThrow("Chưa có lịch làm việc");
  });
  it("accepts just the tax date and rejects invalid calendar dates", () => {
    expect(misaInvoiceDateSchema.safeParse(date).success).toBe(true);
    for (const patch of [{ invoiceDate: "" }, { invoiceDate: "2026-02-30" }]) {
      expect(misaInvoiceDateSchema.safeParse({ ...date, ...patch }).success).toBe(false);
    }
  });
  it("preserves legacy provider dates without falling back to an internal date", () => {
    expect(savedMisaInvoiceDate({ invoiceDate: null, payload: { InvDate: "2026-10-15" } })).toBe("2026-10-15");
    expect(savedMisaInvoiceDate({ payload: { issueDate: "2026-09-01" } })).toBeNull();
  });
});
