const pad2 = (n: number) => String(Math.max(1, Math.round(n))).padStart(2, "0");

/**
 * Trích xuất tên viết tắt pháp nhân công ty (Bên B) từ CompanyProfile.name
 * Ví dụ: "CÔNG TY TNHH DỊCH VỤ KẾ TOÁN THUẾ KLTN" -> "KLTN"
 * "CÔNG TY CỔ PHẦN ĐẦU TƯ ABC" -> "ABC"
 */
export function extractCompanyShortName(name: string | null | undefined): string {
  if (!name || !name.trim()) return "KLTN";
  const clean = name.trim().toUpperCase();
  // Loại bỏ các tiền tố công ty phổ biến
  const withoutPrefix = clean
    .replace(/^CÔNG TY\s+(TNHH\s+MTV|TNHH|CỔ PHẦN|CP|DOANH NGHIỆP TƯ NHÂN|DNTN)\s+/i, "")
    .replace(/^CÔNG TY\s+/i, "")
    .trim();

  // Nếu phần còn lại chứa chữ in hoa liên tiếp (như ABC, KLTN, DHP), lấy từ cuối cùng hoặc cụm viết tắt
  const words = withoutPrefix.split(/\s+/).filter(Boolean);
  if (words.length === 0) return "KLTN";
  
  // Ưu tiên từ cuối cùng nếu là chữ in hoa ngắn (như KLTN, ABC)
  const lastWord = words[words.length - 1].replace(/[^A-Z0-9]/g, "");
  if (lastWord.length >= 2 && lastWord.length <= 6) {
    return lastWord;
  }

  // Hoặc ghép các chữ cái đầu tiên của các từ
  const initials = words.map((w) => w[0]).join("").replace(/[^A-Z0-9]/g, "");
  return initials.slice(0, 5) || "KLTN";
}

/**
 * Sinh số hợp đồng chuẩn: <Tên viết tắt pháp nhân Bên B>-<MÃ KHÁCH HÀNG>-<SỐ HỢP ĐỒNG 2 CHỮ SỐ>
 * Ví dụ: ABC-KH001-01 hoặc KLTN-KH0001-01
 */
export function generateContractCode(
  companyShortName: string | null | undefined,
  customerFileCode: string | null | undefined,
  contractIndex: number = 1
): string {
  const comp = (companyShortName || "KLTN").trim().toUpperCase();
  const custCode = (customerFileCode || "KH001").trim().toUpperCase();
  const seq = pad2(contractIndex);
  return `${comp}-${custCode}-${seq}`;
}

/**
 * Sinh số phụ lục chuẩn: <SỐ HỢP ĐỒNG GỐC>-PL<SỐ PHỤ LỤC 2 CHỮ SỐ>
 * Ví dụ: ABC-KH001-01-PL01
 */
export function addendumCode(baseCode: string | null | undefined, existingCount: number = 0): string {
  const b = (baseCode ?? "").trim();
  if (!b) return "";
  return `${b}-PL${pad2(existingCount + 1)}`;
}

