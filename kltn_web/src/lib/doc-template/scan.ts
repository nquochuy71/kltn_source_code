import PizZip from "pizzip";

// Quét thẻ {{...}} trong file .docx người dùng tải lên.
// QUAN TRỌNG: Phải bóc thẻ XML trước rồi mới dò {{...}}. Word thường xuyên cắt một thẻ thành nhiều
// đoạn <w:r> khi người dùng soạn/sửa (vd "{{par" + "ty_a_name}}"). Bóc XML rồi mới ghép run text
// giúp nhận diện chính xác 100% các từ khóa.

export type ScanResult = {
  /// Thẻ thường {{ten}} (đã bỏ trùng, giữ thứ tự xuất hiện)
  tags: string[];
  /// Tên khối mở {{#ten}} hoặc {{^ten}}
  sections: string[];
  /// Khối mở mà KHÔNG có {{/ten}} đóng lại (hoặc ngược lại)
  unbalanced: string[];
  /// Số cặp {{ và }} có bị lệch nhau không
  braceMismatch: boolean;
};

/// Kiểm tra tệp đúng chuẩn .docx (ZIP + có word/document.xml). Chặn file giả mạo đổi đuôi.
export function isDocxBuffer(buf: Buffer): boolean {
  try {
    const zip = new PizZip(buf);
    return !!zip.file("word/document.xml");
  } catch {
    return false;
  }
}

/// Gộp text của mọi phần XML trong tệp Word: thân văn bản, header, footer, bảng biểu...
export function docxPlainText(buf: Buffer): string {
  const zip = new PizZip(buf);
  const names = Object.keys(zip.files).filter(
    (n) => /^word\/.*\.xml$/.test(n) && !n.includes("/_rels/")
  );
  return names
    .map((n) => zip.file(n)?.asText() ?? "")
    .join("\n")
    .replace(/<[^>]+>/g, ""); // Bóc sạch thẻ XML -> nối các run bị cắt rời
}

export function extractPlaceholders(buf: Buffer): ScanResult {
  const text = docxPlainText(buf);
  const tags: string[] = [];
  const opens: string[] = [];
  const closes: string[] = [];

  for (const m of text.matchAll(/\{\{([^{}]{1,120}?)\}\}/g)) {
    const raw = m[1].trim();
    if (!raw) continue;
    if (raw.startsWith("#") || raw.startsWith("^")) opens.push(raw.slice(1).trim());
    else if (raw.startsWith("/")) closes.push(raw.slice(1).trim());
    else if (!tags.includes(raw)) tags.push(raw);
  }

  const uniq = (a: string[]) => [...new Set(a)];
  const openSet = uniq(opens);
  const closeSet = uniq(closes);
  const unbalanced = [
    ...openSet.filter((s) => !closeSet.includes(s)),
    ...closeSet.filter((s) => !openSet.includes(s)),
  ];

  // Đếm cặp ngoặc: lệch nghĩa là còn thẻ hở ("{{party_a_name}" hoặc "{{party_a_name")
  const open2 = (text.match(/\{\{/g) ?? []).length;
  const close2 = (text.match(/\}\}/g) ?? []).length;

  return { tags, sections: openSet, unbalanced: uniq(unbalanced), braceMismatch: open2 !== close2 };
}
