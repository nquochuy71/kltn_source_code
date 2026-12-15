"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { FileText, Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { sendQuoteEmailAction } from "../quote-email-actions";
import type { QuoteEmailPreview } from "../quote-email";

const field = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 disabled:opacity-60";

export function SendQuoteDialog({ preview, onClose }: { preview: QuoteEmailPreview; onClose: () => void }) {
  const router = useRouter();
  const [subject, setSubject] = useState(preview.subject);
  const [message, setMessage] = useState(preview.message);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);
  const send = async () => {
    if (sending.current || !subject.trim() || !message.trim()) return;
    sending.current = true;
    setPending(true);
    setError("");
    try {
      const result = await sendQuoteEmailAction({ leadId: preview.leadId, requestId: preview.requestId,
        quoteHash: preview.quoteHash, subject, message });
      if (!result.success) { setError(result.error); return; }
      toast.success(`Đã gửi báo giá tới ${result.data.recipient}.`);
      if (result.data.warning) toast.warning(result.data.warning);
      onClose();
      router.refresh();
    } catch {
      setError("Mất kết nối khi gửi. Hãy kiểm tra email/nhật ký trước khi thử lại để tránh gửi trùng.");
    } finally {
      sending.current = false;
      setPending(false);
    }
  };

  return <Dialog.Root open onOpenChange={(open) => { if (!open && !sending.current) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
      <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl">
        <div className="space-y-1 border-b border-zinc-200 px-6 py-4">
          <Dialog.Title className="text-lg font-semibold">Gửi báo giá</Dialog.Title>
          <Dialog.Description className="text-sm text-zinc-500">Gửi báo giá đã lưu dưới dạng tệp Word tới email liên hệ của khách hàng.</Dialog.Description>
        </div>
        <div className="space-y-4 overflow-y-auto px-6 py-5">
          <label className="block space-y-1 text-sm font-medium">Người nhận
            <input aria-label="Email người nhận báo giá" value={preview.recipient} readOnly className={`${field} bg-zinc-50 text-zinc-600`} />
          </label>
          <label className="block space-y-1 text-sm font-medium">Tiêu đề
            <input value={subject} onChange={(event) => setSubject(event.target.value)} maxLength={255} disabled={pending} className={field} />
          </label>
          <label className="block space-y-1 text-sm font-medium">Nội dung
            <textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={5000} rows={7} disabled={pending} className={field} />
          </label>
          <div className="flex items-center gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-sm">
            <FileText className="h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
            <div><p className="font-medium">Báo giá.docx</p><p className="text-zinc-500">{preview.itemsCount} dịch vụ · {new Intl.NumberFormat("vi-VN").format(preview.grandTotal)} ₫</p></div>
          </div>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        </div>
        <div className="flex justify-end gap-3 border-t border-zinc-200 px-6 py-4">
          <button type="button" onClick={onClose} disabled={pending} className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium disabled:opacity-50">Hủy</button>
          <button type="button" onClick={send} disabled={pending || !subject.trim() || !message.trim()} className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50">
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {pending ? "Đang gửi..." : "Gửi báo giá"}
          </button>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
