function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

export function buildInvoiceReminderEmail(input: { message: string; customerName: string; period: string | null; remaining: bigint; paymentUrl: string }) {
  const remaining = new Intl.NumberFormat("vi-VN").format(input.remaining) + " ₫";
  const note = "Số tiền trong email được ghi nhận tại thời điểm gửi. Mở liên kết để xem công nợ mới nhất. Đây là liên kết riêng, vui lòng không chia sẻ.";
  const warning = "CHỈ THỬ NGHIỆM — Không chuyển tiền thật. Trang thanh toán sử dụng tài khoản mô phỏng SePay.";
  const safeUrl = escapeHtml(input.paymentUrl);
  return {
    text: `${input.message.trim()}\n\nCòn phải thu tại thời điểm gửi: ${remaining}\nXem công nợ và thanh toán: ${input.paymentUrl}\n\n${note}\n${warning}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;padding:24px;border:1px solid lightgray;border-radius:10px;color:black">
      <h2 style="font-size:18px">THÔNG BÁO ĐỐI SOÁT PHÍ DỊCH VỤ</h2>
      <div style="white-space:pre-wrap;font-size:14px;line-height:1.6">${escapeHtml(input.message.trim())}</div>
      <p>Khách hàng: <strong>${escapeHtml(input.customerName)}</strong><br>Kỳ dịch vụ: ${escapeHtml(input.period || "—")}<br>Còn phải thu tại thời điểm gửi: <strong>${escapeHtml(remaining)}</strong></p>
      <p><a href="${safeUrl}" style="display:inline-block;padding:12px 18px;background:black;color:white;border-radius:6px;text-decoration:none">Xem công nợ và thanh toán</a></p>
      <p style="font-size:12px">${note}</p><p style="font-size:12px;font-weight:bold">${warning}</p>
      <p style="font-size:12px">Nếu nút không mở được, sao chép liên kết này vào trình duyệt:<br><a href="${safeUrl}">${safeUrl}</a></p>
      <p style="font-size:12px">Email từ bộ phận kế toán KLTN ERP/CRM. Vui lòng phản hồi nếu cần đối soát.</p>
    </div>`,
  };
}
