import "server-only";
import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";
import type { TemplateDef } from "./catalog";
import { sampleDataFor } from "./sample";
import { hasValidQuoteQrPlacement } from "@/lib/sales/quote-docx";

export type RenderCheck = { ok: true } | { ok: false; errors: string[] };

type DocxError = {
  message?: string;
  properties?: {
    explanation?: string;
    errors?: DocxError[];
  };
};

function flatten(err: unknown): string[] {
  const e = err as DocxError;
  const nested = e?.properties?.errors;
  if (Array.isArray(nested) && nested.length) return nested.flatMap(flatten);
  const msg = e?.properties?.explanation ?? e?.message ?? String(err);
  return [msg];
}

export function renderCheck(def: TemplateDef, buffer: Buffer): RenderCheck {
  try {
    const doc = new Docxtemplater(new PizZip(buffer), {
      delimiters: { start: "{{", end: "}}" },
      paragraphLoop: true,
      linebreaks: true,
    });
    doc.render(sampleDataFor(def));
    const zip = doc.getZip();
    if (def.owner === "quote" && !hasValidQuoteQrPlacement(zip, doc.getFullText())) {
      return { ok: false, errors: ["Đặt {{qr_sentinel}} đúng một lần, trên một dòng riêng trong phần nội dung chính."] };
    }
    zip.generate({ type: "nodebuffer" });
    return { ok: true };
  } catch (err) {
    // Thu gọn tối đa 5 lỗi đầu tiên
    return { ok: false, errors: [...new Set(flatten(err))].slice(0, 5) };
  }
}
