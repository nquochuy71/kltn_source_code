// Ngày kiểu VN (dd/mm/yyyy) ↔ ISO (yyyy-mm-dd) — hàm THUẦN, không đụng Date/múi giờ.
//
// VÌ SAO KHÔNG DÙNG `new Date(...)` Ở ĐÂY: chuỗi "2026-07-15" được JS hiểu là UTC midnight, đổi sang
// múi giờ máy có thể lùi về 14/07 → người dùng nhập 15 mà lưu ra 14. Cả file chỉ cắt/ghép CHUỖI nên
// không bao giờ lệch ngày, chạy giống hệt trên mọi máy/múi giờ. (Chỉ `homNayIso()` chạm Date, và nó
// khoá cứng múi giờ VN.)
//
// ISO là dạng LƯU (state, server action, DB). dd/mm/yyyy là dạng NGƯỜI ĐỌC. Không trộn lẫn.

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const VN_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;

/// Ngày có thật không (bắt 31/02, 29/02 năm không nhuận…).
export function ngayHopLe(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || y < 1000 || y > 9999) return false;
  const nhuan = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const soNgay = [31, nhuan ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  return d <= soNgay;
}

/// "2026-07-15" → "15/07/2026". Rỗng/không hợp lệ → "" (ô để trống, KHÔNG hiện "Invalid Date").
export function isoToVn(iso: string | null | undefined): string {
  const m = ISO_RE.exec(String(iso ?? "").trim());
  if (!m) return "";
  const [, y, mo, d] = m;
  if (!ngayHopLe(+y, +mo, +d)) return "";
  return `${d}/${mo}/${y}`;
}

/// "15/07/2026" → "2026-07-15". Gõ dở/không hợp lệ → "" (chưa lưu gì, không đoán bừa).
export function vnToIso(vn: string | null | undefined): string {
  const m = VN_RE.exec(String(vn ?? "").trim());
  if (!m) return "";
  const [, d, mo, y] = m;
  if (!ngayHopLe(+y, +mo, +d)) return "";
  return `${y}-${mo}-${d}`;
}

/// Mask lúc GÕ: chỉ giữ chữ số, tự chèn "/" → "15072026" thành "15/07/2026".
/// KHÔNG chặn giá trị dở dang (người ta đang gõ) — việc kiểm hợp lệ để vnToIso lo lúc blur.
export function maskVn(raw: string): string {
  const so = String(raw ?? "").replace(/\D/g, "").slice(0, 8);
  if (so.length <= 2) return so;
  if (so.length <= 4) return `${so.slice(0, 2)}/${so.slice(2)}`;
  return `${so.slice(0, 2)}/${so.slice(2, 4)}/${so.slice(4)}`;
}

/// Hôm nay theo GIỜ VN, dạng ISO. Dùng cho giá trị mặc định/so sánh.
/// KHÔNG lấy `new Date().toISOString().slice(0,10)` — đó là UTC, mà VN = UTC+7 nên khoảng
/// **00:00–06:59 sáng giờ VN** nó trả về NGÀY HÔM TRƯỚC (vd 06:00 ngày 15/07 → '2026-07-14').
export function homNayIso(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
}

/// Lưới tháng cho lịch: tuần bắt đầu THỨ 2 (kiểu VN). Trả mảng 0 = ô trống đầu tháng.
export const THU_VN = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"] as const;
export function luoiThang(year: number, month0: number): (number | null)[] {
  const soNgay = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  const thuDau = (new Date(Date.UTC(year, month0, 1)).getUTCDay() + 6) % 7; // T2 = 0
  return [...Array(thuDau).fill(null), ...Array.from({ length: soNgay }, (_, i) => i + 1)];
}
