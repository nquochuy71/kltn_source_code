export const lockedQuoteMessage = "Cơ hội đã chốt. Báo giá chỉ được xem và xuất; hãy lập phụ lục hợp đồng hoặc cơ hội mới nếu cần thay đổi thỏa thuận.";

export function isQuoteLocked(status: string) {
  return status === "WON";
}
