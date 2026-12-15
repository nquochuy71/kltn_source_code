export const paymentPresets = [
  ["50% tạm ứng", "Đợt 1: Tạm ứng 50% phí dịch vụ sau khi xác nhận báo giá.\nĐợt 2: Thanh toán 50% còn lại sau khi hoàn thành dịch vụ."],
  ["100% đầu kỳ", "Thanh toán 100% phí dịch vụ ngay khi ký hợp đồng."],
  ["Định kỳ tháng", "Thanh toán từ ngày 05 đến ngày 10 hằng tháng."],
  ["Định kỳ quý", "Thanh toán vào ngày 05 đầu mỗi quý kê khai thuế."],
] as const;

export function currentQuoteDate() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date()).split("/");
  return parts.reverse().join("-");
}

export const defaultQuoteTitle = "BÁO GIÁ DỊCH VỤ";

export function currentQuoteNumber(fileCode?: string | null) {
  const [year, month, day] = currentQuoteDate().split("-");
  return `BG-${day}${month}${year.slice(-2)}${fileCode?.trim() ? `-${fileCode.trim()}` : ""}`;
}
