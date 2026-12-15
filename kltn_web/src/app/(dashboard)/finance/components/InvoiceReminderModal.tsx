"use client";

import { useState, useEffect, useTransition, useCallback } from "react";
import {
  Sparkles,
  Copy,
  Check,
  RefreshCw,
  X,
  Loader2,
  AlertCircle,
  Building2,
  Mail,
  Send,
} from "lucide-react";
import { toast } from "sonner";
import { formatCurrency, formatDate } from "@/lib/format";
import {
  generateInvoiceReminderDraftAction,
  sendInvoiceReminderEmailAction,
} from "@/modules/finance/actions";
import type { SerializedInvoice } from "./InvoiceTab";

export interface InvoiceReminderModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice: SerializedInvoice | null;
}

export function InvoiceReminderModal({
  isOpen,
  onClose,
  invoice,
}: InvoiceReminderModalProps) {
  if (!isOpen || !invoice) return null;

  return (
    <InvoiceReminderContent
      key={invoice.id}
      invoice={invoice}
      onClose={onClose}
    />
  );
}

function InvoiceReminderContent({
  invoice,
  onClose,
}: {
  invoice: SerializedInvoice;
  onClose: () => void;
}) {
  const [message, setMessage] = useState("");
  const [toEmail, setToEmail] = useState("");
  const [metadata, setMetadata] = useState<{
    provider: string;
    model: string;
    isOverdue: boolean;
    daysOverdue: number;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [isSendingEmail, startSendEmailTransition] = useTransition();

  const loadDraft = useCallback((invId: string) => {
    startTransition(async () => {
      try {
        const res = await generateInvoiceReminderDraftAction(invId);
        if (res.success && res.data) {
          setMessage(res.data.message);
          if (res.data.recipientEmail) {
            setToEmail(res.data.recipientEmail);
          }
          setMetadata({
            provider: res.data.provider,
            model: res.data.model,
            isOverdue: res.data.isOverdue,
            daysOverdue: res.data.daysOverdue,
          });
        } else {
          toast.error(res.error || "Không thể tạo bản nháp nhắc nợ");
        }
      } catch {
        toast.error("Không thể kết nối đến máy chủ");
      }
    });
  }, []);

  useEffect(() => {
    loadDraft(invoice.id);
  }, [invoice.id, loadDraft]);

  const remaining = Math.max(0, invoice.amount - invoice.paidAmount);
  const isOverdue = metadata?.isOverdue ?? invoice.isOverdue;
  const daysOverdue = metadata?.daysOverdue ?? 0;

  const handleCopy = async () => {
    if (!message.trim()) return;
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      toast.success("Đã sao chép nội dung nhắc nợ vào bộ nhớ tạm!");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error("Không thể sao chép tự động. Vui lòng chọn và copy thủ công.");
    }
  };

  const handleSendEmail = () => {
    if (!toEmail.trim()) {
      toast.error("Vui lòng nhập địa chỉ email người nhận.");
      return;
    }
    if (!message.trim()) {
      toast.error("Nội dung thông báo không được để trống.");
      return;
    }

    startSendEmailTransition(async () => {
      try {
        const res = await sendInvoiceReminderEmailAction({
          invoiceId: invoice.id,
          toEmail: toEmail.trim(),
          message: message.trim(),
        });

        if (res.success) {
          toast.success(res.message || "Đã gửi email nhắc phí thành công!");
        } else {
          toast.error(res.error || "Gửi email thất bại.");
        }
      } catch {
        toast.error("Không thể kết nối đến máy chủ.");
      }
    });
  };

  const handleRegenerate = () => {
    loadDraft(invoice.id);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="w-full max-w-xl rounded-xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-zinc-100 pb-4 dark:border-zinc-800">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-brand-50 p-2 text-brand-600 dark:bg-brand-950/50 dark:text-brand-400">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50">
                Soạn thông báo nhắc phí dịch vụ
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                AI tự động tổng hợp công nợ và soạn thảo văn bản đối soát gửi khách hàng
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Invoice Summary Card */}
        <div className="mt-4 rounded-lg border border-zinc-150 bg-zinc-50/70 p-3.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/50">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/60 pb-2 dark:border-zinc-800">
            <div className="flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-zinc-100">
              <Building2 className="h-3.5 w-3.5 text-zinc-500" />
              <span>{invoice.customer.name}</span>
            </div>
            {isOverdue ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-300">
                <AlertCircle className="h-3 w-3" />
                {daysOverdue > 0 ? `Quá hạn ${daysOverdue} ngày` : "Quá hạn thanh toán"}
              </span>
            ) : (
              <span className="inline-flex items-center rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:border-blue-900/40 dark:bg-blue-950/40 dark:text-blue-300">
                Chưa đến hạn
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2.5 sm:grid-cols-3">
            <div>
              <span className="block text-[10px] uppercase tracking-wider text-zinc-400">Hóa đơn</span>
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                {invoice.number || "—"} ({invoice.period || "Kỳ phí"})
              </span>
            </div>
            <div>
              <span className="block text-[10px] uppercase tracking-wider text-zinc-400">Hạn thanh toán</span>
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                {formatDate(invoice.dueDate)}
              </span>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <span className="block text-[10px] uppercase tracking-wider text-zinc-400">Dư nợ cần thu</span>
              <span className="font-bold text-red-600 dark:text-red-400">
                {formatCurrency(remaining)}
              </span>
            </div>
          </div>
        </div>

        {/* Recipient Email Input */}
        <div className="mt-3.5 space-y-1">
          <label htmlFor="recipient-email" className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
            Email người nhận (khách hàng):
          </label>
          <div className="relative">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
              <Mail className="h-3.5 w-3.5 text-zinc-400" />
            </div>
            <input
              type="email"
              id="recipient-email"
              value={toEmail}
              onChange={(e) => setToEmail(e.target.value)}
              placeholder="vd: ketoan@khachhang.com"
              disabled={isPending || isSendingEmail}
              className="w-full rounded-lg border border-zinc-200 bg-white py-2 pl-9 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </div>
          {!toEmail && !isPending && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">
              Khách hàng chưa có email người liên hệ mặc định. Bạn có thể nhập email để gửi trực tiếp.
            </p>
          )}
        </div>

        {/* Message Editor Area */}
        <div className="mt-3.5 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="reminder-message" className="font-semibold text-zinc-700 dark:text-zinc-300">
              Nội dung thông báo (có thể chỉnh sửa trực tiếp):
            </label>
            <span className="text-[11px] text-zinc-400">{message.length} ký tự</span>
          </div>

          <div className="relative">
            {isPending ? (
              <div className="flex h-32 flex-col items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50/50 dark:border-zinc-800 dark:bg-zinc-900/30">
                <Loader2 className="h-5 w-5 animate-spin text-brand-600 dark:text-brand-400" />
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  AI đang đọc dữ liệu hóa đơn và soạn thảo nội dung...
                </span>
              </div>
            ) : (
              <textarea
                id="reminder-message"
                rows={5}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                disabled={isSendingEmail}
                placeholder="Nội dung nhắc nợ sẽ hiển thị tại đây..."
                className="w-full rounded-lg border border-zinc-200 bg-white p-3 text-xs leading-relaxed text-zinc-900 placeholder:text-zinc-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
              />
            )}
          </div>

        </div>


        {/* Action Buttons */}
        <div className="mt-5 flex items-center justify-between border-t border-zinc-100 pt-4 dark:border-zinc-800">
          <button
            type="button"
            onClick={handleRegenerate}
            disabled={isPending || isSendingEmail}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isPending ? "animate-spin" : ""}`} />
            <span>Tạo lại</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isPending || isSendingEmail}
              className="rounded-lg px-3 py-2 text-xs font-semibold text-zinc-600 transition hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={handleCopy}
              disabled={isPending || isSendingEmail || !message.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? "Đã sao chép!" : "Sao chép (Zalo/Mess)"}</span>
            </button>
            <button
              type="button"
              onClick={handleSendEmail}
              disabled={isPending || isSendingEmail || !message.trim() || !toEmail.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-brand-600 disabled:opacity-50"
            >
              {isSendingEmail ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>{isSendingEmail ? "Đang gửi..." : "Gửi email"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

