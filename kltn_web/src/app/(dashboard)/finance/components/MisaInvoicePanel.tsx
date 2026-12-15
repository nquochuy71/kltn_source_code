"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { isoToVn } from "@/lib/date-vn";
import type { MisaInvoiceDateInput } from "@/modules/finance/misa-invoice-date-input";
import { erpButtonClass } from "@/components/ui/erp-button";
import { useConfirm } from "@/components/common/ConfirmProvider";
import { getMisaInvoiceAction, prepareMisaInvoiceAction, previewMisaInvoiceAction, publishMisaInvoiceAction } from "@/modules/finance/misa-actions";
import type { InvoiceDraftInput } from "@/modules/finance/invoice-draft";
import { isMisaPublicationLocked, misaFailureMessage } from "@/modules/finance/misa-outcome";

type Context = Extract<Awaited<ReturnType<typeof getMisaInvoiceAction>>, { success: true }>["data"];

function InvoiceDownloadMenu({ url }: { url: string }) {
  const menuRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const dismissOutside = (event: PointerEvent) => {
      if (menuRef.current && event.target instanceof Node && !menuRef.current.contains(event.target)) menuRef.current.open = false;
    };
    const dismissEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !menuRef.current?.open) return;
      event.preventDefault();
      menuRef.current.open = false;
      menuRef.current.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("keydown", dismissEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("keydown", dismissEscape);
    };
  }, []);

  function close() {
    if (!menuRef.current) return;
    menuRef.current.open = false;
    menuRef.current.querySelector("summary")?.focus();
  }

  return <details ref={menuRef} className="relative" onBlur={(event) => {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
  }}>
    <summary aria-label="Tải hóa đơn" title="Tải hóa đơn" className="inline-flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-md border-0 bg-transparent text-zinc-600 transition-colors hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30 dark:text-zinc-300 dark:hover:text-brand-400 [&::-webkit-details-marker]:hidden"><Download aria-hidden="true" className="h-4 w-4" /></summary>
    <div className="absolute left-0 top-full z-30 mt-1 min-w-32 rounded-lg border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-950">
      {["Pdf", "Xml"].map((format) => <a key={format} href={`${url}?format=${format}`} onClick={close} className="block rounded px-3 py-2 text-sm hover:bg-zinc-100 focus-visible:bg-zinc-100 focus-visible:outline-brand-500 dark:hover:bg-zinc-800 dark:focus-visible:bg-zinc-800">{format.toUpperCase()}</a>)}
    </div>
  </details>;
}

export function MisaInvoicePanel({ invoiceId, invoiceDate = "", onInvoiceDateLoad, onInvoiceDateError, canWrite, blocked, canPublish = true, persisted = true, getDraft, onBusyChange, onPublicationLockChange, onPreview }: {
  invoiceId: string;
  invoiceDate?: string;
  onInvoiceDateLoad?: (date: string | null) => void;
  onInvoiceDateError?: (message: string) => void;
  canWrite: boolean;
  blocked: boolean;
  canPublish?: boolean;
  persisted?: boolean;
  getDraft?: () => InvoiceDraftInput | null;
  onBusyChange?: (busy: boolean) => void;
  onPublicationLockChange?: (locked: boolean | null) => void;
  onPreview?: (url: string | null, detail?: { previewDate: string; dateSource: "chosen" | "document" }) => void;
}) {
  const confirm = useConfirm();
  const [context, setContext] = useState<Context | null>(null);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const running = useRef(false);
  const load = useCallback(async () => {
    const result = await getMisaInvoiceAction({ invoiceId, allowUnsaved: !persisted });
    if (!result.success) throw new Error(result.error);
    setContext(result.data);
    setLoadFailed(false);
    setSubmitted(isMisaPublicationLocked(result.data.issue));
  }, [invoiceId, persisted]);

  useEffect(() => {
    let active = true;
    getMisaInvoiceAction({ invoiceId, allowUnsaved: !persisted }).then((result) => {
      if (!active) return;
      if (result.success) setContext(result.data);
      else { setLoadFailed(true); toast.error(result.error); }
    }).catch(() => { if (active) { setLoadFailed(true); toast.error("Không tải được trạng thái hóa đơn điện tử."); } });
    return () => { active = false; };
  }, [invoiceId, persisted]);

  async function prepare(date: MisaInvoiceDateInput) {
    const result = await prepareMisaInvoiceAction({ invoiceId, date });
    if (!result.success) throw new Error(result.error);
    return result.data;
  }

  async function run(action: "preview" | "publish" | "reload") {
    if (running.current || (action === "publish" && !canPublish)) return;
    if (action === "publish" && !invoiceDate) {
      const message = "Vui lòng chọn ngày lập hóa đơn trước khi phát hành.";
      onInvoiceDateError?.(message); toast.error(message); return;
    }
    const date: MisaInvoiceDateInput = { invoiceDate };
    const draft = action === "preview" ? getDraft?.() : undefined;
    if (action === "preview" && getDraft && !draft) return;
    running.current = true;
    setBusy(true);
    onBusyChange?.(true);
    try {
      if (action === "preview") {
        onPreview?.(null);
        const result = await previewMisaInvoiceAction({ invoiceId, ...(invoiceDate ? { date } : {}), ...(draft ? { draft } : {}) });
        if (!result.success) throw new Error(result.error);
        onPreview?.(result.data.previewUrl, { previewDate: result.data.previewDate, dateSource: result.data.dateSource });
      }
      else if (action === "publish") {
        if (!context?.ready || !context.series) throw new Error(context?.reason ?? "Chưa tải được cấu hình phát hành MISA.");
        const series = context.series;
        if (!await confirm({ title: "Phát hành hóa đơn?", description: `Ngày lập hóa đơn ${isoToVn(date.invoiceDate)}, ký hiệu ${series}. Nội dung và ngày hóa đơn sẽ được khóa sau khi gửi.`, confirmLabel: "Phát hành" })) return;
        // Refresh the saved payload and its validity window, then publish in this same interaction.
        // A draft preview or an expired preview must never be reused for publication.
        const prepared = await prepare(date);
        if (!prepared.publishable || prepared.series !== series) throw new Error("Dữ liệu hoặc ký hiệu MISA đã thay đổi. Vui lòng tải lại trước khi phát hành.");
        setSubmitted(true);
        const result = await publishMisaInvoiceAction({ invoiceId, refId: prepared.refId, payloadHash: prepared.payloadHash, sandboxConfirmed: true });
        if (!result.success) throw new Error(result.error);
        const published = result.data;
        if (!published) throw new Error("Chưa nhận được trạng thái yêu cầu. Không gửi phát hành lại khi chưa rõ kết quả.");
        setContext((previous) => previous ? { ...previous, issue: published } : previous);
        setSubmitted(isMisaPublicationLocked(published));
        if (published.status === "ISSUED" && published.transactionId) {
          onPreview?.(`/api/finance/invoices/${encodeURIComponent(invoiceId)}/misa/download?format=Pdf&disposition=inline`);
          toast.success("Đã phát hành hóa đơn.");
        } else if (published.status === "FAILED") toast.error(misaFailureMessage(published.errorCode));
        else if (published.status === "QUEUED") toast.message("Đã xếp hàng phát hành. Hệ thống sẽ tự xử lý khi đến lượt.");
        else toast.message("Yêu cầu đang chờ kết quả MISA. Hệ thống sẽ tự đối soát, không gửi lại hóa đơn.");
      }
    } catch (error) { toast.error(error instanceof Error ? error.message : "Không thể xử lý hóa đơn điện tử."); }
    finally {
      try { await load(); } catch { setLoadFailed(true); /* Do not unlock an uncertain publication. */ }
      running.current = false;
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  const issue = context?.issue;
  const issueStatus = issue?.status;
  const sent = submitted || isMisaPublicationLocked(issue);
  const issued = issue?.status === "ISSUED";
  const disabled = busy || blocked || !context?.ready;
  const unavailable = context && !context.ready ? context.reason ?? undefined : blocked ? "Chứng từ đang xử lý hoặc dữ liệu không hợp lệ" : undefined;
  const download = `/api/finance/invoices/${encodeURIComponent(invoiceId)}/misa/download`;

  useEffect(() => {
    if (context) onInvoiceDateLoad?.(context.issue?.invoiceDate ?? null);
  }, [context, onInvoiceDateLoad]);

  useEffect(() => {
    onPublicationLockChange?.(busy || submitted ? true : context ? sent : null);
  }, [busy, submitted, context, sent, onPublicationLockChange]);

  useEffect(() => {
    if (!issueStatus || !["QUEUED", "PUBLISHING", "UNKNOWN"].includes(issueStatus)) return;
    let active = true;
    let checking = false;
    const poll = async () => {
      if (!active || checking || running.current || document.visibilityState !== "visible") return;
      checking = true;
      try {
        const result = await getMisaInvoiceAction({ invoiceId, allowUnsaved: !persisted });
        if (!active) return;
        if (!result.success) { setLoadFailed(true); return; }
        setContext(result.data); setSubmitted(isMisaPublicationLocked(result.data.issue)); setLoadFailed(false);
        if (result.data.issue?.status === "ISSUED" && result.data.issue.transactionId) {
          onPreview?.(`/api/finance/invoices/${encodeURIComponent(invoiceId)}/misa/download?format=Pdf&disposition=inline`);
          toast.success("Đã phát hành hóa đơn.");
        }
      } catch { if (active) setLoadFailed(true); }
      finally { checking = false; }
    };
    const timer = window.setInterval(() => void poll(), 5000);
    document.addEventListener("visibilitychange", poll);
    return () => { active = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", poll); };
  }, [invoiceId, persisted, issueStatus, onPreview]);

  return <div id="misa-invoice" className="contents">
    {canWrite && !sent && <>
      <button type="button" disabled={disabled || !canPublish} title={!canPublish ? "Xác nhận trước khi phát hành" : unavailable} onClick={() => void run("publish")} className={erpButtonClass("primary", "sm")}>Phát hành</button>
      <button type="button" aria-controls="invoice-document-preview" disabled={disabled} title={unavailable} onClick={() => void run("preview")} className={erpButtonClass("neutral", "sm")}>Xem trước</button>
    </>}
    {issued && <>
      <button type="button" aria-controls="invoice-document-preview" onClick={() => onPreview?.(`${download}?format=Pdf&disposition=inline`)} className={erpButtonClass("neutral", "sm")}>Xem trước</button>
      <InvoiceDownloadMenu url={download} />
    </>}
    {issue?.status === "QUEUED" && <span role="status" className="text-xs text-amber-700 dark:text-amber-400">{context?.queueBlocker ? `Đã xếp hàng · đang gửi ${context.queueBlocker}` : issue.lastCheckError ? "Đã xếp hàng · đang kiểm tra lại kết nối MISA" : "Đã xếp hàng phát hành"}</span>}
    {issue?.status === "PUBLISHING" && <span role="status" className="text-xs text-zinc-500">Đang gửi phát hành…</span>}
    {issue?.status === "FAILED" && <span role="alert" className="max-w-xl text-xs text-red-600">{misaFailureMessage(issue.errorCode)}</span>}
    {issue?.status === "UNKNOWN" && <span role="status" className="text-xs text-amber-700 dark:text-amber-400">{issue.reconcileAttempts >= 5 ? "Chưa xác định kết quả · cần đối soát với MISA" : "Chờ đối soát MISA · hệ thống tự tra cứu"}</span>}
    {loadFailed && <button type="button" disabled={busy} onClick={() => void run("reload")} className={erpButtonClass("secondary", "sm")}>Thử lại</button>}
    {(busy || (!context && !loadFailed)) && <Loader2 role="status" aria-label="Đang xử lý hóa đơn điện tử" className="h-4 w-4 animate-spin text-zinc-500" />}
  </div>;
}
