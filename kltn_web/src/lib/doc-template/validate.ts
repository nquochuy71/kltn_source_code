import { allowedTags, TAG_ALIASES, type TemplateDef } from "./catalog";
import type { ScanResult } from "./scan";

export type UnknownTag = { tag: string; suggestion: string | null };

export type ValidateResult = {
  unknown: UnknownTag[];
  missingRequired: string[];
  structural: string[];
  /// Có được phép lưu không (chặn nếu có thẻ lạ hoặc lỗi cấu trúc)
  blocked: boolean;
  tagCount: number;
};

export function normalizeVn(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

/// Khoảng cách sửa (Levenshtein) để đối chiếu tên thẻ gõ sai
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    prev = cur;
  }
  return prev[b.length];
}

/// Gợi ý tên đúng cho một thẻ lạ: tra alias trước, rồi đo khoảng cách
export function suggestTag(tag: string, allowed: Iterable<string>): string | null {
  const norm = normalizeVn(tag).replace(/[\s-]+/g, "_");
  const tags = new Set(allowed);
  const quoteAliases: Record<string, string> = {
    so_bao_gia: "quote_no", ngay_bao_gia: "quote_date", ten_khach_hang: "client_name",
    tong_tien: "total_amount", tong_cong: "total_amount", bang_chu: "total_amount_in_words",
    so_tai_khoan: "bank_account_number", chu_tai_khoan: "bank_account_holder",
    ngan_hang: "bank_name", chi_nhanh: "bank_branch", noi_dung_chuyen_khoan: "transfer_content",
    phuong_thuc_thanh_toan: "payment_terms_desc", detail_description: "name",
    detail_unitname: "unit", detail_quantity: "quantity", detail_unitprice: "price", note: "note",
  };
  const alias = tags.has("quote_no") ? quoteAliases[norm] : TAG_ALIASES[tag] ?? TAG_ALIASES[norm];
  if (alias && tags.has(alias)) return alias;

  let best: string | null = null;
  let bestScore = Infinity;
  for (const cand of tags) {
    const d = editDistance(norm, normalizeVn(cand));
    if (d < bestScore) {
      bestScore = d;
      best = cand;
    }
  }
  // Chỉ gợi ý khi độ lệch nhỏ (dưới 1/3 độ dài thẻ)
  const limit = Math.max(2, Math.floor(norm.length / 3));
  return best && bestScore <= limit ? best : null;
}

export function validateTemplate(scan: ScanResult, def: TemplateDef): ValidateResult {
  const allowed = allowedTags(def);
  const unknown: UnknownTag[] = [];

  // Thẻ thường + tên khối đều phải nằm trong bộ biến của mẫu
  for (const tag of [...scan.tags, ...scan.sections]) {
    if (allowed.has(tag)) continue;
    if (unknown.some((u) => u.tag === tag)) continue;
    unknown.push({ tag, suggestion: suggestTag(tag, allowed) });
  }

  const present = new Set([...scan.tags, ...scan.sections]);
  if (def.owner === "quote" && !scan.sections.includes("items")) present.delete("items");
  const missingRequired = def.required.filter((r) => !present.has(r));

  const structural: string[] = [];
  if (scan.tags.length === 0 && scan.sections.length === 0) {
    structural.push("Tệp không chứa từ khóa {{...}} nào — nhiều khả năng đây không phải file mẫu.");
  }
  for (const s of scan.unbalanced) {
    structural.push(`Khối {{#${s}}} và {{/${s}}} không khớp nhau — thiếu một trong hai thẻ.`);
  }
  if (scan.braceMismatch) {
    structural.push("Có thẻ bị hở dấu ngoặc (số lượng {{ và }} không bằng nhau).");
  }

  return {
    unknown,
    missingRequired,
    structural,
    blocked: unknown.length > 0 || structural.length > 0 || (def.owner === "quote" && missingRequired.length > 0),
    tagCount: scan.tags.length + scan.sections.length,
  };
}

/// Diễn giải tiếng Việt các vấn đề phát hiện cho người dùng
export function describeIssues(res: ValidateResult, def: TemplateDef): string[] {
  const out: string[] = [];
  for (const u of res.unknown) {
    out.push(
      u.suggestion
        ? `Từ khóa {{${u.tag}}} không hợp lệ, vui lòng đổi thành {{${u.suggestion}}}.`
        : `Từ khóa {{${u.tag}}} không có trong hệ thống — hãy xóa hoặc sửa từ khóa này.`
    );
  }
  out.push(...res.structural);
  if (res.missingRequired.length) {
    const labels = res.missingRequired.map((r) => {
      const v = def.vars.find((x) => x.name === r);
      return v ? `{{${r}}} (${v.label})` : `{{${r}}}`;
    });
    out.push(`Thiếu từ khóa quan trọng: ${labels.join(", ")}.`);
  }
  return out;
}
