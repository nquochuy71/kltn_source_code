import { z } from "zod";

export const trimmedString = z
  .string()
  .transform((v) => v.trim())
  .transform((v) => (v === "" ? undefined : v));

export const nullableString = z
  .preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().trim().nullable().optional(),
  )
  .transform((v) => v ?? null);

export const vndAmount = z
  .preprocess((v) => (v == null ? "" : String(v)), z.string())
  .transform((s) => {
    const n = s ? Number(s.replace(/[,.\s]/g, "")) : 0;
    return Number.isFinite(n) ? BigInt(Math.round(n)) : 0n;
  });

export const vndAmountNullable = z
  .preprocess((v) => (v == null ? "" : String(v)), z.string())
  .transform((s) => {
    if (!s.trim()) return null;
    const n = Number(s.replace(/[,.\s]/g, ""));
    return Number.isFinite(n) ? BigInt(Math.round(n)) : null;
  });

export const dateOrNull = z
  .preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.union([z.string(), z.date(), z.null()]).optional(),
  )
  .transform((v) => {
    if (!v) return null;
    const d = v instanceof Date ? v : new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  });

export const monthPeriod = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}$/, "Kỳ phải dạng YYYY-MM");
