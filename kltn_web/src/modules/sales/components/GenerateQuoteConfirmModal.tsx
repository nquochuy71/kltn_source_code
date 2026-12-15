"use client";

import { useEffect, useState, useTransition } from "react";
import Image from "next/image";
import { Download, FileText, Landmark } from "lucide-react";
import { toast } from "sonner";
import { erpButtonClass } from "@/components/ui/erp-button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { DateField } from "@/components/ui/date-field";
import { defaultTransferContent, normalizeTransferContent } from "@/lib/finance/vietqr";
import { exportQuoteDocxAction, previewQuoteQrAction, type getQuoteExportContextAction, type QuoteItemPayload } from "../quote-actions";
import { currentQuoteDate, defaultQuoteTitle, paymentPresets } from "../quote-export-options";
import { isQuoteLocked } from "../lib/quote-policy";


export type QuoteExportContext = Awaited<ReturnType<typeof getQuoteExportContextAction>>;
const field = "block w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus-visible:border-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500/20";
const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });

export function GenerateQuoteConfirmModal({ context, items: draftItems, vatPercent: draftVatPercent, discountPercent: draftDiscountPercent, paymentTerms: draftPaymentTerms, grandTotal: draftGrandTotal, onClose }: {
  context: QuoteExportContext;
  items: QuoteItemPayload[];
  vatPercent: number;
  discountPercent: number;
  paymentTerms: string;
  grandTotal: number;

  onClose: () => void;
}) {
  const { lead, accounts, quoteNumber } = context;
  const locked = isQuoteLocked(lead.status);
  const items = context.savedQuote?.items ?? draftItems;
  const vatPercent = context.savedQuote?.vatPercent ?? draftVatPercent;
  const discountPercent = context.savedQuote?.discountPercent ?? draftDiscountPercent;
  const paymentTerms = context.savedQuote?.paymentTerms ?? draftPaymentTerms;
  const grandTotal = context.savedQuote?.grandTotal ?? draftGrandTotal;
  const [title, setTitle] = useState(defaultQuoteTitle);
  const [date, setDate] = useState(currentQuoteDate);
  const [notes, setNotes] = useState(() => items.map((item) => (item.note ?? "").replace(/^\[(ONEOFF|RECURRING|MILESTONE|KHOI_TAO|DINH_KY_THANG|DINH_KY_QUY|DINH_KY_NAM|VU_VIEC)\]\s*/, "")));
  const [terms, setTerms] = useState(locked ? paymentTerms : (paymentTerms || paymentPresets[0][1]));
  const [bankId, setBankId] = useState(accounts.find((bank) => bank.isDefault)?.id ?? accounts[0]?.id ?? "");
  const [amountInput, setAmountInput] = useState("");
  const [contentInput, setContentInput] = useState(defaultTransferContent);
  const [preview, setPreview] = useState<{ key: string; image: string | null }>();
  const [exporting, startExport] = useTransition();
  const [exportErrors, setExportErrors] = useState<string[]>([]);
  const bank = accounts.find((account) => account.id === bankId);
  const bankVersion = bank?.updatedAt.toISOString();
  const content = normalizeTransferContent(contentInput);
  const amount = amountInput ? Number(amountInput) : undefined;
  const validAmount = !amountInput || (/^\d{1,12}$/.test(amountInput) && (amount ?? 0) > 0);
  const previewKey = JSON.stringify([bankId, amountInput, content]);

  useEffect(() => {
    if (!bankId || !validAmount) return;
    let current = true;
    const timer = setTimeout(async () => {
      const image = await previewQuoteQrAction(lead.id, { bankId, bankVersion, amount, content }).catch(() => null);
      if (current) setPreview({ key: previewKey, image });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [lead.id, bankId, bankVersion, amount, content, validAmount, previewKey]);

  const exportQuote = () => startExport(async () => {
    setExportErrors([]);
    try {
      const result = await exportQuoteDocxAction(lead.id, {
        title, date, terms,
        transfer: { bankId: bankId || undefined, bankVersion, amount: bankId ? amount : undefined, content },
        draft: { vatPercent, discountPercent, items: items.map((item, index) => ({ ...item, note: notes[index] })) },
      });
      if (!result.success || !result.base64 || !result.filename) {
        setExportErrors(result.validationErrors ?? [result.error || "Không thể xuất báo giá."]);
        return;
      }
      const link = document.createElement("a");
      link.href = `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${result.base64}`;
      link.download = result.filename;
      link.click();
      toast.success("Đã xuất báo giá.");
      onClose();
    } catch {
      toast.error("Không thể tạo file báo giá.");
    }
  });

  return (
    <Sheet open onOpenChange={(open) => { if (!open && !exporting) onClose(); }}>
      <SheetContent side="bottom" className="mx-auto flex max-w-5xl flex-col overflow-hidden border border-zinc-200 bg-white">
        <header className="flex shrink-0 items-center gap-3 border-b border-zinc-200 px-4 py-4 pr-12 sm:pl-6">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><FileText className="size-5" aria-hidden="true" /></span>
          <div>
            <SheetTitle className="text-lg">Xuất báo giá Word</SheetTitle>
            <p className="text-sm text-zinc-500">Kiểm tra nội dung và VietQR trước khi tải file.</p>
          </div>
        </header>
        <form className="flex min-h-0 flex-col text-sm" onSubmit={(event) => { event.preventDefault(); if (!bank || validAmount) exportQuote(); }}>
          <div className="min-h-0 overflow-y-auto overscroll-contain bg-zinc-50 px-4 py-4 sm:px-6">
            <div className="grid gap-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] md:items-start">
              <div className="min-w-0 space-y-5 rounded-xl border border-zinc-200 bg-white p-4">
                <fieldset className="grid min-w-0 gap-2" disabled={exporting}>
                  <legend className="font-semibold">Thông tin báo giá</legend>
                  <label>Tiêu đề<input className={field} value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={240} /></label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label>Số báo giá<input className={field} readOnly value={quoteNumber} /></label>
                    <div><p>Ngày lập</p><DateField value={date} onChange={setDate} aria-label="Ngày lập báo giá" required /></div>
                  </div>
                  <p className="font-medium">{lead.companyName || "Quý khách hàng"}</p>
                  <p>{[lead.contactName, lead.contactPhone, lead.contactEmail].filter(Boolean).join(" · ")}</p>
                </fieldset>
                <fieldset className="grid min-w-0 gap-2" disabled={exporting || locked}>
                  <legend className="font-semibold">Dịch vụ và ghi chú</legend>
                  {items.map((item, index) => (
                    <label key={index} className="grid gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                      <span className="font-medium">{item.serviceName}<span className="block text-xs font-normal tabular-nums text-zinc-500">{item.quantity} × {money.format(item.unitPrice)}</span></span>
                      <input className={field} value={notes[index]} placeholder="Ghi chú cho dòng dịch vụ" maxLength={4000}
                        onChange={(event) => setNotes((previous) => previous.map((note, row) => row === index ? event.target.value : note))} />
                    </label>
                  ))}
                </fieldset>
                <fieldset className="grid min-w-0 gap-2" disabled={exporting || locked}>
                  <legend className="font-semibold">Phương thức thanh toán</legend>
                  <div className="flex flex-wrap gap-2">
                    {paymentPresets.map(([label, text]) => (
                      <button key={label} type="button" aria-pressed={terms === text} className={erpButtonClass(terms === text ? "soft" : "secondary", "sm")} onClick={() => setTerms(text)}>{label}</button>
                    ))}
                  </div>
                  <textarea aria-label="Nội dung phương thức thanh toán" value={terms} maxLength={4000} rows={3}
                    className={field} onChange={(event) => setTerms(event.target.value)} />
                </fieldset>
              </div>
              <div className="min-w-0 rounded-xl border border-zinc-200 bg-white p-4">
                <fieldset className="grid min-w-0 gap-2" disabled={exporting}>
                  <legend className="mb-2 font-semibold"><span className="flex items-center gap-2"><Landmark className="size-4 text-brand-700" aria-hidden="true" />Chuyển khoản và VietQR</span></legend>
                  <label>Tài khoản nhận tiền
                    <select value={bankId} onChange={(event) => setBankId(event.target.value)} className={field}>
                      <option value="">Không kèm chuyển khoản</option>
                      {accounts.map((account) => <option key={account.id} value={account.id}>{account.bankName} · {account.accountNumber} · {account.name}{account.isDefault ? " (Mặc định)" : ""}</option>)}
                    </select>
                  </label>
                  {bank && (
                    <div className="grid min-w-0 gap-3 rounded-xl border border-brand-200 bg-brand-50 p-3">
                      <div className="grid gap-2">
                        <div>
                          <p className="font-semibold">{bank.accountHolder}</p>
                          <p>{bank.bankName} · {bank.accountNumber}</p>
                          <p>{bank.bankBranch}</p>
                        </div>
                        <label>Số tiền QR (VND)<input className={field} inputMode="numeric" value={amountInput} maxLength={12}
                          placeholder="Để trống để khách tự nhập" onChange={(event) => setAmountInput(event.target.value)} /></label>
                        {!validAmount && <p role="alert" className="text-red-700">Nhập số nguyên dương, tối đa 12 chữ số.</p>}
                        <label>Nội dung chuyển khoản<input className={field} value={contentInput} maxLength={50}
                          onChange={(event) => setContentInput(event.target.value)} onBlur={() => setContentInput(content)} /></label>
                      </div>
                      <div className="mx-auto grid min-h-40 w-40 place-items-center rounded-lg bg-white p-2 text-center text-xs text-zinc-600" aria-live="polite">
                        {preview?.key === previewKey && preview.image
                          ? <Image src={preview.image} alt="Mã VietQR xem trước" width={160} height={160} unoptimized />
                          : <p>{!validAmount ? "Số tiền chưa hợp lệ" : preview?.key === previewKey ? "Chưa tạo được QR" : "Đang tạo QR…"}</p>}
                      </div>
                    </div>
                  )}
                </fieldset>
              </div>
            </div>
          </div>
          {exportErrors.length > 0 && (
            <div role="alert" className="max-h-28 shrink-0 overflow-y-auto border-t border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800 sm:px-6">
              <p className="font-semibold">Chưa thể xuất báo giá</p>
              <ul className="list-disc pl-5">{exportErrors.map((error) => <li key={error}>{error}</li>)}</ul>
            </div>
          )}
          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-zinc-200 bg-white px-4 py-3 sm:px-6">
            <div>
              <p className="text-xs font-medium text-zinc-500">Tổng thanh toán</p>
              <p className="text-lg font-semibold tabular-nums text-brand-700">{money.format(grandTotal)}</p>
              <p className="text-xs text-zinc-500">VAT {vatPercent}%{discountPercent > 0 ? ` · Chiết khấu ${discountPercent}%` : ""}</p>
            </div>
            <div className="ml-auto flex flex-wrap justify-end gap-2">
            <button type="button" className={erpButtonClass("secondary")} disabled={exporting} onClick={onClose}>Hủy</button>
            <button className={erpButtonClass()} type="submit" disabled={exporting || (Boolean(bank) && !validAmount) || !date || !items.length}>
              <Download className="size-4" aria-hidden="true" />{exporting ? "Đang xuất…" : "Tải báo giá .docx"}
            </button>
            </div>
          </footer>
        </form>
      </SheetContent>
    </Sheet>
  );
}
