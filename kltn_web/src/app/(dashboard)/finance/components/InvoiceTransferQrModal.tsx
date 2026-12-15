"use client";

import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, CheckCircle2, Copy, ExternalLink, Loader2, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { erpButtonClass } from "@/components/ui/erp-button";
import { formatCurrency } from "@/lib/format";
import { createInvoicePaymentRequestAction, getInvoiceTransferStatusAction } from "@/modules/finance/bank-transfer-actions";
import { startInvoiceTransferPolling, type InvoiceTransferProgress } from "./invoice-transfer-polling";

export type { InvoiceTransferProgress } from "./invoice-transfer-polling";

type QrPayment = Extract<Awaited<ReturnType<typeof createInvoicePaymentRequestAction>>, { success: true }> ["data"];

function CopyValue({ label, value }: { label: string; value: string }) {
  async function copy() {
    try { await navigator.clipboard.writeText(value); toast.success(`Đã sao chép ${label.toLowerCase()}`); }
    catch { toast.error("Không thể sao chép. Hãy chọn và sao chép nội dung bên dưới."); }
  }
  return <div className="flex min-w-0 items-start justify-between gap-3"><div className="min-w-0"><dt className="text-xs text-zinc-500">{label}</dt><dd className="mt-1 select-text break-all text-sm font-semibold">{value}</dd></div><button type="button" onClick={() => void copy()} aria-label={`Sao chép ${label.toLowerCase()}`} className="mt-2 rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 focus-visible:outline-brand-500 dark:hover:bg-zinc-800"><Copy className="h-4 w-4" /></button></div>;
}

export function InvoiceTransferQrModal({ invoiceId, initialProgress, onClose, onProgress }: {
  invoiceId: string;
  initialProgress: Pick<InvoiceTransferProgress, "amount" | "paidAmount" | "status">;
  onClose: () => void;
  onProgress: (progress: InvoiceTransferProgress) => void;
}) {
  const [qr, setQr] = useState<QrPayment | null>(null);
  const [loading, setLoading] = useState(true);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [imageError, setImageError] = useState(false);
  const [requestVersion, setRequestVersion] = useState(0);
  const [pollVersion, setPollVersion] = useState(0);
  const [pollError, setPollError] = useState<string | null>(null);
  const [pollPaused, setPollPaused] = useState(false);
  const [progress, setProgress] = useState<InvoiceTransferProgress | null>(null);
  const callback = useRef(onProgress);
  const lastResult = useRef(`${initialProgress.status}:${initialProgress.amount}:${initialProgress.paidAmount}`);
  useEffect(() => { callback.current = onProgress; }, [onProgress]);

  useEffect(() => {
    let active = true;
    async function create() {
      try {
        const result = await createInvoicePaymentRequestAction({ invoiceId });
        if (!active) return;
        if (!result.success) { setRequestError(result.error); return; }
        setQr(result.data);
        setImageError(false);
      } catch { if (active) setRequestError("Không thể lấy QR chuyển khoản. Hãy kiểm tra kết nối và thử lại."); }
      finally { if (active) setLoading(false); }
    }
    void create();
    return () => { active = false; };
  }, [invoiceId, requestVersion]);

  useEffect(() => {
    if (!qr) return;
    return startInvoiceTransferPolling({
      invoiceId,
      query: getInvoiceTransferStatusAction,
      onProgress: (value) => {
        setProgress(value);
        const fingerprint = `${value.status}:${value.amount}:${value.paidAmount}`;
        if (fingerprint !== lastResult.current) { lastResult.current = fingerprint; callback.current(value); }
      },
      onError: (message, paused) => { setPollError(message); setPollPaused(paused); },
    });
  }, [invoiceId, qr, pollVersion]);

  function requestQr() { if (loading) return; setLoading(true); setRequestError(null); setRequestVersion((value) => value + 1); }
  const amount = progress?.amount ?? initialProgress.amount;
  const paidAmount = progress?.paidAmount ?? initialProgress.paidAmount;
  const remaining = progress?.remaining ?? (BigInt(amount) > BigInt(paidAmount) ? BigInt(amount) - BigInt(paidAmount) : 0n).toString();
  const paid = BigInt(remaining) <= 0n;
  const draft = progress?.status === "DRAFT";

  return <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" />
    <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-800 dark:bg-zinc-950 sm:p-6">
      <div className="flex items-start justify-between gap-3"><div><Dialog.Title className="text-lg font-semibold">QR chuyển khoản</Dialog.Title><Dialog.Description className="mt-1 text-sm text-zinc-500">{qr ? `${qr.invoiceNumber || "Hóa đơn"} · ${qr.customerName}` : "Tạo mã thanh toán riêng cho hóa đơn và theo dõi khoản thu."}</Dialog.Description></div><Dialog.Close aria-label="Đóng QR chuyển khoản" className="rounded-lg p-1 text-zinc-500 hover:bg-zinc-100 focus-visible:outline-brand-500 dark:hover:bg-zinc-800"><X className="h-5 w-5" /></Dialog.Close></div>
      {loading ? <p role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-zinc-500"><Loader2 className="h-5 w-5 animate-spin" />Đang tạo QR chuyển khoản…</p> : requestError ? <div className="mt-4 space-y-3"><p role="alert" className="text-sm text-red-600 dark:text-red-400">{requestError}</p><button type="button" onClick={requestQr} className={erpButtonClass("secondary", "sm")}><RefreshCw className="h-4 w-4" />Thử lại</button></div> : qr && <>
        <div aria-live="polite" className="mt-4 grid grid-cols-2 gap-3 border-b border-zinc-200 pb-4 text-sm dark:border-zinc-800"><div><p className="text-xs text-zinc-500">Đã thu trên hóa đơn</p><p className="mt-1 font-semibold text-brand-700 dark:text-brand-400">{formatCurrency(BigInt(paidAmount))}</p></div><div><p className="text-xs text-zinc-500">Còn phải thu</p><p className="mt-1 font-semibold">{formatCurrency(BigInt(remaining))}</p></div></div>
        {paid ? <p role="status" className="mt-5 flex items-center gap-2 text-sm font-semibold text-brand-700 dark:text-brand-400"><CheckCircle2 className="h-5 w-5" />Hóa đơn đã thanh toán đủ. Đã dừng theo dõi tự động.</p> : draft ? <p role="alert" className="mt-5 text-sm text-amber-800 dark:text-amber-300">Hóa đơn đã trở về nháp. Không sử dụng mã này để thanh toán.</p> : <div className="mt-5 grid items-start gap-5 sm:grid-cols-[12rem_minmax(0,1fr)]"><div className="space-y-2">
          {imageError ? <p role="alert" className="rounded-lg border border-red-200 p-3 text-xs text-red-600">Không tải được ảnh QR. Bạn vẫn có thể dùng mã thanh toán để mô phỏng giao dịch.</p> : <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white p-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- QR endpoint is dynamic; never proxy or cache payment images through Next Image. */}
            <img src={qr.qrUrl} alt={`QR chuyển khoản thử nghiệm cho hóa đơn ${qr.invoiceNumber || invoiceId}`} width={240} height={240} referrerPolicy="no-referrer" onError={() => setImageError(true)} className="h-auto w-full" />
          </div>}
        </div><dl className="min-w-0 space-y-3 text-sm"><div><dt className="text-xs text-zinc-500">Ngân hàng thụ hưởng</dt><dd className="mt-1 font-semibold">{qr.bankName}</dd></div><CopyValue label="Số tài khoản" value={qr.accountNumber} /><div><dt className="text-xs text-zinc-500">Người nhận</dt><dd className="mt-1 break-words font-semibold">{qr.holderName}</dd></div><CopyValue label="Mã thanh toán / nội dung chuyển khoản" value={qr.code} /><div><dt className="text-xs text-zinc-500">Số tiền </dt><dd className="mt-1 font-semibold">{formatCurrency(BigInt(qr.amount))}</dd></div></dl></div>}
        {!paid && !draft && qr.amount !== remaining && <div className="mt-4 space-y-2"><p className="text-xs text-amber-800 dark:text-amber-300">Số còn phải thu đã thay đổi. QR phía trên vẫn giữ số tiền khi tạo; cập nhật QR nếu cần thanh toán tiếp.</p><button type="button" onClick={requestQr} className={erpButtonClass("secondary", "sm")}><RefreshCw className="h-4 w-4" />Cập nhật QR theo số còn lại</button></div>}
        <a href="https://my.sepay.vn/" target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-brand-700 underline focus-visible:outline-brand-500 dark:text-brand-400">Mở SePay<ExternalLink className="h-3.5 w-3.5" /></a>
        {pollError && <div className="mt-4 space-y-2"><p role="alert" className="text-xs text-red-600 dark:text-red-400">{pollError}{pollPaused ? " Đã tạm dừng theo dõi sau 3 lần lỗi." : " Hệ thống sẽ thử lại."}</p>{pollPaused && <button type="button" onClick={() => { setPollPaused(false); setPollError(null); setPollVersion((value) => value + 1); }} className={erpButtonClass("secondary", "sm")}><RefreshCw className="h-4 w-4" />Tiếp tục theo dõi</button>}</div>}
      </>}
      <div className="mt-5 flex justify-end border-t border-zinc-200 pt-4 dark:border-zinc-800"><Dialog.Close className={erpButtonClass("secondary", "sm")}>Đóng</Dialog.Close></div>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
