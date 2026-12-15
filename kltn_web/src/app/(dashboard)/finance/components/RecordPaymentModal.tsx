"use client";

import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { PaymentChannel, PaymentLedgerKind } from "@prisma/client";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/format";
import { homNayIso } from "@/lib/date-vn";
import { DateField, MonthField } from "@/components/ui/date-field";
import { recordPaymentAction, getCustomerUnpaidInvoicesAction } from "@/modules/finance/actions";
import type { CustomerListItem, SerializedInvoice, UnpaidInvoiceItem } from "./InvoiceTab";

export type PaymentInvoice = Pick<SerializedInvoice, "id" | "customerId" | "number" | "period" | "amount" | "paidAmount">;

export function RecordPaymentModal({
  isOpen,
  onClose,
  customers,
  invoice,
  onSuccess,
  onBankTransfer,
}: {
  isOpen: boolean;
  onClose: () => void;
  customers: CustomerListItem[];
  invoice: PaymentInvoice | null;
  onSuccess: () => void;
  onBankTransfer: (invoiceId: string) => void;
}) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [unpaidInvoices, setUnpaidInvoices] = useState<UnpaidInvoiceItem[]>(() => invoice ? [{ ...invoice, remaining: invoice.amount - invoice.paidAmount }] : []);
  const [selectedCustomerId, setSelectedCustomerId] = useState(() => invoice?.customerId || "");
  const [selectedInvoiceId, setSelectedInvoiceId] = useState(() => invoice?.id || "");
  const [paidDate, setPaidDate] = useState(homNayIso);
  const [suggestedAmount, setSuggestedAmount] = useState(() => invoice ? (invoice.amount - invoice.paidAmount) : 0);
  const [paymentChannel, setPaymentChannel] = useState("");
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const isBankTransfer = paymentChannel === PaymentChannel.BANK_TRANSFER;

  useEffect(() => {
    if (!selectedCustomerId || invoice) {
      return;
    }
    let active = true;
    getCustomerUnpaidInvoicesAction(selectedCustomerId).then((res) => {
      if (active && res.success && res.data) {
        setUnpaidInvoices(res.data as unknown as UnpaidInvoiceItem[]);
      }
    });
    return () => {
      active = false;
    };
  }, [selectedCustomerId, invoice]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmitting) return;
    const formData = new FormData(e.currentTarget);
    const channel = formData.get("paymentChannel");
    setPaymentError(null);
    if (channel === PaymentChannel.BANK_TRANSFER) {
      if (!selectedInvoiceId) {
        setPaymentError("Vui lòng chọn hóa đơn để tạo QR chuyển khoản.");
        return;
      }
      // Creating a payment request is not receiving money. Only the webhook records this transfer.
      onBankTransfer(selectedInvoiceId);
      return;
    }
    if (channel !== PaymentChannel.CASH) {
      setPaymentError("Vui lòng chọn phương thức thanh toán.");
      return;
    }
    setIsSubmitting(true);

    const raw = {
      customerId: selectedCustomerId,
      invoiceId: selectedInvoiceId || undefined,
      amount: formData.get("amount"),
      paidDate: paidDate,
      period: formData.get("period"),
      kind: selectedInvoiceId ? PaymentLedgerKind.PAYMENT : PaymentLedgerKind.PREPAID,
      paymentChannel: PaymentChannel.CASH,
      note: formData.get("note"),
    };

    try {
      const res = await recordPaymentAction(raw);
      if (res.success) {
        toast.success(res.message);
        onSuccess();
        onClose();
      } else {
        toast.error(res.error || "Lỗi khi ghi nhận thanh toán");
      }
    } catch {
      toast.error("Không thể kết nối đến máy chủ");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleInvoiceChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const id = e.target.value;
    setSelectedInvoiceId(id);
    const found = unpaidInvoices.find((x) => x.id === id);
    if (found) {
      setSuggestedAmount(found.remaining);
    }
  };

  return (
    <Dialog.Root open={isOpen} onOpenChange={(open) => { if (!open && !isSubmitting) onClose(); }}><Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" />
      <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-center justify-between border-b pb-4 mb-4 dark:border-zinc-800">
          <Dialog.Title className="font-bold text-lg text-zinc-900 dark:text-zinc-50">Thanh toán hóa đơn</Dialog.Title>
          <Dialog.Close disabled={isSubmitting} aria-label="Đóng" className="rounded-lg p-1 text-zinc-400 hover:text-zinc-600 focus-visible:outline-brand-500 dark:hover:text-zinc-200">
            <X className="h-5 w-5" />
          </Dialog.Close>
        </div>
        <Dialog.Description className="sr-only">Chọn tiền mặt để ghi nhận tiền đã thu, hoặc chuyển khoản để mở QR và chờ xác nhận ngân hàng.</Dialog.Description>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
              Khách hàng <span className="text-red-500">*</span>
            </label>
            <select
              value={selectedCustomerId}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedCustomerId(val);
                setSelectedInvoiceId("");
                if (!val) {
                  setUnpaidInvoices([]);
                }
              }}
              disabled={invoice !== null}
              className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none disabled:opacity-60"
            >
              <option value="">Chọn khách hàng...</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.taxCode})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
              Hóa đơn cần gạch nợ (Tùy chọn)
            </label>
            <select
              value={selectedInvoiceId}
              onChange={handleInvoiceChange}
              disabled={invoice !== null}
              className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none disabled:opacity-60"
            >
              <option value="">Không gạch nợ hóa đơn (Nộp dư / Đặt cọc trước)</option>
              {unpaidInvoices.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.number} - Kỳ {inv.period} (Còn nợ: {formatCurrency(inv.remaining)})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                {isBankTransfer ? "Còn phải thu (VNĐ)" : "Số tiền thu thực tế (VNĐ)"} <span className="text-red-500">*</span>
              </label>
              <input
                name="amount"
                type="number"
                required
                defaultValue={suggestedAmount || ""}
                key={`${selectedInvoiceId}:${isBankTransfer ? "qr" : "cash"}`}
                readOnly={isBankTransfer}
                min="1"
                className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="receipt-payment-channel" className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                Phương thức thanh toán <span className="text-red-500">*</span>
              </label>
              <select
                id="receipt-payment-channel"
                name="paymentChannel"
                required
                value={paymentChannel}
                onChange={(event) => { setPaymentChannel(event.target.value); setPaymentError(null); }}
                className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500"
              >
                <option value="" disabled>Chọn phương thức...</option>
                <option value={PaymentChannel.CASH}>Tiền mặt</option>
                <option value={PaymentChannel.BANK_TRANSFER}>Chuyển khoản</option>
              </select>
            </div>
          </div>

          <p className="text-xs text-zinc-500">{isBankTransfer ? "Bấm Thanh toán để mở QR theo số còn nợ mới nhất. Hệ thống chỉ ghi thu sau khi nhận xác nhận tiền vào; tạo QR chưa làm thay đổi công nợ." : "Tiền mặt: chỉ xác nhận khoản tiền đã thực nhận. Chuyển khoản: tiếp tục tới QR, không ghi thu bằng tay."}</p>
          {paymentError && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{paymentError}</p>}

          {!isBankTransfer && <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                Ngày thu tiền <span className="text-red-500">*</span>
              </label>
              <DateField value={paidDate} onChange={setPaidDate} />
            </div>
            <div>
              <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
                Kỳ thu tiền <span className="text-red-500">*</span>
              </label>
              <MonthField name="period" required defaultValue={homNayIso().slice(0, 7)} className="w-full" />
            </div>
          </div>}

          {!isBankTransfer && <div>
            <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block mb-1">
              Ghi chú / Số chứng từ
            </label>
            <textarea
              name="note"
              rows={2}
              placeholder="Ví dụ: Khách chuyển khoản Techcombank..."
              className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none resize-none"
            />
          </div>}

          <div className="flex justify-end gap-3 pt-4 border-t dark:border-zinc-800">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="rounded-lg border px-4 py-2.5 text-sm font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-300"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-semibold text-sm px-5 py-2.5 disabled:opacity-50"
            >
              {isSubmitting ? "Đang ghi nhận…" : paymentChannel === PaymentChannel.CASH ? "Ghi nhận thu tiền mặt" : "Thanh toán"}
            </button>
          </div>
        </form>
      </Dialog.Content>
    </Dialog.Portal></Dialog.Root>
  );
}

