"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { formatCurrency, formatDate } from "@/lib/format";
import { erpButtonClass } from "@/components/ui/erp-button";
import type { PublicInvoicePaymentData } from "../public-payment-types";

export function PublicInvoicePayment({ token, initialData }: { token: string; initialData: PublicInvoicePaymentData }) {
  const [data, setData] = useState(initialData);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const inFlight = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    const controller = new AbortController();
    inFlight.current = controller;
    setRefreshing(true);
    let timedOut = false;
    const timeout = window.setTimeout(() => { timedOut = true; controller.abort(); }, 12000);
    // Never leave the old QR actionable while a newer balance is being checked.
    try {
      const response = await fetch(`/api/public/invoice-payments/${encodeURIComponent(token)}`, {
        cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal,
      });
      const result = await response.json();
      if (!mounted.current || controller.signal.aborted) return;
      if (!response.ok || !result.success) throw new Error(result.message || "Không thể cập nhật công nợ.");
      setData(result.data);
      setImageFailed(false);
      setError(null);
    } catch (cause) {
      if (mounted.current && (timedOut || !controller.signal.aborted)) setError(timedOut ? "Kiểm tra công nợ quá thời gian. Vui lòng thử lại trước khi thanh toán." : cause instanceof Error ? cause.message : "Không thể cập nhật công nợ. Vui lòng thử lại trước khi thanh toán.");
    } finally {
      window.clearTimeout(timeout);
      if (inFlight.current === controller) {
        inFlight.current = null;
        if (mounted.current) setRefreshing(false);
      }
    }
  }, [token]);

  useEffect(() => {
    mounted.current = true;
    const check = () => { if (document.visibilityState === "visible") void refresh(); };
    const timer = window.setInterval(check, 15000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    check();
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
      inFlight.current?.abort(); inFlight.current = null;
    };
  }, [refresh]);

  return <main className="mx-auto w-full max-w-2xl space-y-5 px-4 py-8 text-zinc-900 dark:text-zinc-100 sm:py-12">
    <div className="flex items-start justify-between gap-4"><div><h1 className="text-2xl font-semibold">Công nợ và thanh toán</h1><p className="mt-1 text-sm text-zinc-500">Hóa đơn {data.invoiceNumber}</p></div><ShieldCheck aria-hidden className="h-7 w-7 shrink-0 text-brand-600" /></div>
    <p role="note" className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"><AlertTriangle aria-hidden className="h-5 w-5 shrink-0" /><span><strong>CHỈ THỬ NGHIỆM — Không chuyển tiền thật.</strong> QR dùng tài khoản mô phỏng SePay. Trang này không có chức năng tự trừ tiền.</span></p>
    <section aria-label="Công nợ hóa đơn" className="space-y-5 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
      {error ? <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p> : <>
        <p className="font-medium">{data.customerName}</p>
        <dl className="space-y-2 text-sm tabular-nums"><div className="flex justify-between gap-3"><dt>Tổng hóa đơn</dt><dd>{formatCurrency(BigInt(data.amount))}</dd></div><div className="flex justify-between gap-3"><dt>Đã thanh toán</dt><dd>{formatCurrency(BigInt(data.paidAmount))}</dd></div><div className="flex justify-between gap-3 border-t pt-3 text-lg font-semibold"><dt>Còn phải thu</dt><dd>{formatCurrency(BigInt(data.remaining))}</dd></div>{data.dueDate && <div className="flex justify-between gap-3"><dt>Hạn thanh toán</dt><dd>{formatDate(data.dueDate)}</dd></div>}</dl>
        {refreshing ? <p role="status" className="flex items-center gap-2 text-sm text-zinc-500"><Loader2 aria-hidden className="h-4 w-4 animate-spin" />Đang kiểm tra số còn phải thu…</p> : data.state === "PAID" ? <p role="status" className="flex items-center gap-2 font-semibold text-brand-700 dark:text-brand-400"><CheckCircle2 aria-hidden className="h-5 w-5" />Đã thanh toán. Quý khách không cần chuyển thêm tiền.</p> : data.qr ? <div className="grid items-start gap-5 sm:grid-cols-[12rem_1fr]">
          <div>{imageFailed ? <p role="alert" className="text-sm text-red-700 dark:text-red-400">Không tải được QR. Vui lòng cập nhật hoặc liên hệ bên cung cấp dịch vụ.</p> : <div className="rounded-lg border border-zinc-200 bg-white p-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- dynamic payment QR must not use the image optimization cache. */}
            <img src={data.qr.url} alt="QR chuyển khoản thử nghiệm theo số còn phải thu" width={240} height={240} referrerPolicy="no-referrer" onError={() => setImageFailed(true)} className="h-auto w-full" />
          </div>}<p className="mt-2 text-xs font-semibold text-amber-800 dark:text-amber-300">QR TEST — Không chuyển tiền thật</p></div>
          <dl className="min-w-0 space-y-3 text-sm"><div><dt className="text-zinc-500">Ngân hàng mô phỏng</dt><dd className="font-medium">{data.qr.bankName}</dd></div><div><dt className="text-zinc-500">Số tài khoản test</dt><dd className="break-all font-medium">{data.qr.accountNumber}</dd></div><div><dt className="text-zinc-500">Tên người nhận test</dt><dd>{data.qr.holderName}</dd></div><div><dt className="text-zinc-500">Nội dung chuyển khoản</dt><dd className="break-all font-mono font-semibold">{data.qr.code}</dd></div></dl>
        </div> : <p role="alert" className="text-sm text-amber-800 dark:text-amber-300">{data.qrUnavailable}</p>}
      </>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4"><p className="text-xs text-zinc-500">Tự kiểm tra mỗi 15 giây khi trang đang hiển thị.</p><button type="button" disabled={refreshing} onClick={() => void refresh()} className={erpButtonClass("secondary", "sm")}><RefreshCw aria-hidden className="h-4 w-4" />Cập nhật công nợ</button></div>
    </section>
    <p className="text-xs leading-relaxed text-zinc-500">Thông tin đúng tại lần kiểm tra gần nhất. Nếu vừa thanh toán, hãy chờ đối soát và cập nhật công nợ trước khi chuyển thêm. Không chia sẻ liên kết riêng này.</p>
  </main>;
}
