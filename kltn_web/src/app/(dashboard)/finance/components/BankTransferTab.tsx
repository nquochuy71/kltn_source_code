"use client";

import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";
import { useDashboardQuery, useDashboardQueryCache } from "@/components/shell/DashboardQuerySession";
import { Check, ExternalLink, Loader2, RefreshCw, Search, X } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/common/ConfirmProvider";
import { erpButtonClass } from "@/components/ui/erp-button";
import { formatCurrency } from "@/lib/format";
import { getInvoicesAction } from "@/modules/finance/actions";
import { getBankTransfersAction, getBankTransferSetupAction, reconcileBankTransferAction } from "@/modules/finance/bank-transfer-actions";

type Transfer = Extract<Awaited<ReturnType<typeof getBankTransfersAction>>, { success: true }> ["data"][number];
type InvoiceOption = { id: string; number: string | null; customerName: string };
const inputClass = "w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-brand-500 disabled:opacity-60 aria-[invalid=true]:border-red-500 aria-[invalid=true]:focus:ring-red-500 dark:border-zinc-700";
const labels = { PENDING_MATCH: "Chờ đối soát", RECORDED: "Đã ghi thu", IGNORED: "Không ghi thu" };

function ReconcileTransferForm({ transfer, onDone, onClose }: { transfer: Transfer; onDone: () => void; onClose: () => void }) {
  const confirm = useConfirm();
  const [invoiceId, setInvoiceId] = useState("");
  const [search, setSearch] = useState("");
  const [options, setOptions] = useState<InvoiceOption[]>([]);
  const [note, setNote] = useState("");
  const [finding, setFinding] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<{ invoiceId?: string; note?: string; submit?: string; search?: string }>({});
  const invoiceRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const active = useRef(true);
  useEffect(() => { active.current = true; invoiceRef.current?.focus(); return () => { active.current = false; }; }, []);

  async function findInvoices() {
    if (finding || submitting) return;
    if (!search.trim()) { setErrors((value) => ({ ...value, search: "Nhập số hóa đơn, tên khách hàng hoặc mã số thuế để tìm." })); return; }
    setFinding(true);
    setErrors((value) => ({ ...value, search: undefined }));
    try {
      const result = await getInvoicesAction({ search: search.trim(), page: 1, limit: 20 });
      if (!active.current) return;
      if (!result.success || !result.data) throw new Error(result.error || "Không thể tìm hóa đơn.");
      const eligible = result.data.items.filter((item) => item.status !== "DRAFT" && !item.isOpening && (item.currency ?? "VND") === "VND");
      setOptions(eligible.map((item) => ({ id: item.id, number: item.number, customerName: item.customer.name })));
      if (!eligible.length) setErrors((value) => ({ ...value, search: "Không tìm thấy hóa đơn VND đã xác nhận. Hãy tìm lại hoặc nhập ID hóa đơn." }));
    } catch (cause) { if (active.current) setErrors((value) => ({ ...value, search: cause instanceof Error ? cause.message : "Không thể kết nối để tìm hóa đơn." })); }
    finally { if (active.current) setFinding(false); }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const validation = { invoiceId: !invoiceId.trim() ? "Chọn hoặc nhập ID hóa đơn cần ghi thu." : undefined, note: note.trim().length < 5 ? "Nhập lý do đối soát tối thiểu 5 ký tự." : undefined };
    setErrors(validation);
    if (validation.invoiceId || validation.note) { (validation.invoiceId ? invoiceRef.current : noteRef.current)?.focus(); return; }
    setSubmitting(true);
    try {
      const selectedInvoice = options.find((item) => item.id === invoiceId.trim());
      const invoiceLabel = selectedInvoice ? `${selectedInvoice.number || selectedInvoice.id} của ${selectedInvoice.customerName}` : `có ID ${invoiceId.trim()}`;
      const agreed = await confirm({ title: "Xác nhận ghi thu giao dịch SePay?", description: `Giao dịch ${transfer.externalId}: ${formatCurrency(BigInt(transfer.amount))} vào hóa đơn ${invoiceLabel}. Bạn phải kiểm tra chứng từ để xác định đúng khách hàng. Toàn bộ số tiền sẽ được ghi nhận; phần dư được cộng vào quỹ trả trước của khách hàng thuộc hóa đơn.`, confirmLabel: "Xác nhận và ghi thu", variant: "warning" });
      if (!active.current || !agreed) return;
      const result = await reconcileBankTransferAction({ transferId: transfer.id, invoiceId: invoiceId.trim(), note: note.trim() });
      if (!active.current) return;
      if (!result.success) { setErrors((value) => ({ ...value, submit: result.error })); return; }
      toast.success("Đã đối soát và ghi nhận khoản chuyển vào hóa đơn.");
      onDone();
    } catch (cause) { if (active.current) setErrors((value) => ({ ...value, submit: cause instanceof Error ? cause.message : "Không thể ghi thu. Hãy kiểm tra kết nối và thử lại." })); }
    finally { if (active.current) setSubmitting(false); }
  }

  return <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4 border-t border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/50">
    <div className="flex items-center justify-between gap-3"><h3 className="text-sm font-semibold">Đối soát giao dịch {transfer.externalId}</h3><button type="button" disabled={submitting} onClick={onClose} aria-label="Đóng đối soát giao dịch" className="rounded-lg p-1 text-zinc-500 focus-visible:outline-brand-500"><X className="h-4 w-4" /></button></div>
    <p className="text-xs leading-relaxed text-amber-800 dark:text-amber-300">Giao dịch này chưa xác định được hóa đơn. Kiểm tra thông tin chuyển khoản và chứng từ trước khi gán; hệ thống không tự đoán tiền thuộc khách hàng nào.</p>
    <div className="grid gap-4 md:grid-cols-2"><div className="space-y-3"><div><label htmlFor={`transfer-search-${transfer.id}`} className="mb-1 block text-xs font-medium">Tìm hóa đơn đã xác nhận</label><div className="flex gap-2"><input id={`transfer-search-${transfer.id}`} value={search} disabled={submitting || finding} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void findInvoices(); } }} aria-invalid={Boolean(errors.search) || undefined} aria-describedby={errors.search ? `transfer-search-error-${transfer.id}` : undefined} className={inputClass} placeholder="Số hóa đơn, khách hàng, MST…" /><button type="button" onClick={() => void findInvoices()} disabled={finding || submitting} aria-label="Tìm hóa đơn" className={erpButtonClass("secondary", "sm")}>{finding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}</button></div>{errors.search && <p id={`transfer-search-error-${transfer.id}`} role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{errors.search}</p>}</div>
      {options.length > 0 && <div><label htmlFor={`transfer-option-${transfer.id}`} className="mb-1 block text-xs font-medium">Kết quả tìm kiếm</label><select id={`transfer-option-${transfer.id}`} disabled={submitting} value={options.some((item) => item.id === invoiceId) ? invoiceId : ""} onChange={(event) => { setInvoiceId(event.target.value); setErrors((value) => ({ ...value, invoiceId: undefined, submit: undefined })); }} className={inputClass}><option value="">Chọn hóa đơn…</option>{options.map((item) => <option key={item.id} value={item.id}>{item.number || item.id} · {item.customerName}</option>)}</select></div>}
      <div><label htmlFor={`transfer-invoice-${transfer.id}`} className="mb-1 block text-xs font-medium">ID hóa đơn cần ghi thu *</label><input ref={invoiceRef} id={`transfer-invoice-${transfer.id}`} value={invoiceId} disabled={submitting} onChange={(event) => { setInvoiceId(event.target.value); setErrors((value) => ({ ...value, invoiceId: undefined, submit: undefined })); }} aria-invalid={Boolean(errors.invoiceId) || undefined} aria-describedby={errors.invoiceId ? `transfer-invoice-error-${transfer.id}` : undefined} className={inputClass} placeholder="Chọn kết quả phía trên hoặc nhập ID" maxLength={100} />{errors.invoiceId && <p id={`transfer-invoice-error-${transfer.id}`} role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{errors.invoiceId}</p>}{invoiceId.trim() && <Link href={`/finance/invoices/${encodeURIComponent(invoiceId.trim())}`} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-brand-700 underline focus-visible:outline-brand-500 dark:text-brand-400">Mở hóa đơn để kiểm tra<ExternalLink className="h-3.5 w-3.5" /></Link>}</div></div>
      <div><label htmlFor={`transfer-note-${transfer.id}`} className="mb-1 block text-xs font-medium">Lý do / căn cứ đối soát *</label><textarea ref={noteRef} id={`transfer-note-${transfer.id}`} value={note} disabled={submitting} onChange={(event) => { setNote(event.target.value); setErrors((value) => ({ ...value, note: undefined, submit: undefined })); }} rows={4} maxLength={1000} aria-invalid={Boolean(errors.note) || undefined} aria-describedby={errors.note ? `transfer-note-error-${transfer.id}` : undefined} className={`${inputClass} resize-y`} placeholder="Ví dụ: Đã đối chiếu nội dung và xác nhận với khách hàng…" />{errors.note && <p id={`transfer-note-error-${transfer.id}`} role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{errors.note}</p>}</div></div>
    {errors.submit && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{errors.submit}</p>}
    <div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={onClose} disabled={submitting} className={erpButtonClass("secondary", "sm")}>Hủy</button><button type="submit" disabled={submitting} className={erpButtonClass("primary", "sm")}>{submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Xác nhận đối soát</button></div>
  </form>;
}

async function loadBankTransfers() {
  const [setup, transfers] = await Promise.all([getBankTransferSetupAction(), getBankTransfersAction()]);
  if (!setup.success) throw new Error(setup.error);
  if (!transfers.success) throw new Error(transfers.error);
  return { setup: setup.data, transfers: transfers.data };
}

export function BankTransferTab() {
  const cache = useDashboardQueryCache();
  const { data, loading, refreshing, error, reload } = useDashboardQuery("finance", "bank-transfers", loadBankTransfers);
  const setup = data?.setup;
  const transfers = data?.transfers ?? [];
  const [reconcilingId, setReconcilingId] = useState<string | null>(null);
  const [filter, setFilter] = useState("ALL");
  const visible = transfers.filter((transfer) => filter === "ALL" || transfer.status === filter);

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <h2 className="text-base font-semibold">Chuyển khoản SePay</h2>
      <button type="button" onClick={reload} disabled={loading || refreshing || Boolean(reconcilingId)} className={erpButtonClass("secondary", "sm")}>{loading || refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}Tải lại</button>
    </div>
    <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 p-4 dark:border-zinc-800"><label htmlFor="bank-transfer-status" className="text-sm font-medium">Giao dịch gần nhất</label><select id="bank-transfer-status" value={filter} disabled={Boolean(reconcilingId)} onChange={(event) => setFilter(event.target.value)} className="rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-zinc-700"><option value="ALL">Tất cả trạng thái</option>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
      {error && <p role="alert" className="border-b border-red-200 p-4 text-sm text-red-600 dark:border-red-900 dark:text-red-400">{error}</p>}
      <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-zinc-50 text-xs text-zinc-500 dark:bg-zinc-900"><tr><th scope="col" className="px-4 py-3">Giao dịch / thời điểm</th><th scope="col" className="px-4 py-3">Nội dung chuyển khoản</th><th scope="col" className="px-4 py-3 text-right">Số tiền</th><th scope="col" className="px-4 py-3">Hóa đơn</th><th scope="col" className="px-4 py-3">Trạng thái</th><th scope="col" className="px-4 py-3 text-right">Thao tác</th></tr></thead><tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
        {loading ? <tr><td colSpan={6} className="p-10 text-center text-zinc-500"><span role="status" className="inline-flex items-center gap-2"><Loader2 className="h-5 w-5 animate-spin" />Đang tải giao dịch…</span></td></tr> : visible.length === 0 ? <tr><td colSpan={6} className="p-10 text-center text-zinc-500">{error ? "Chưa thể tải danh sách. Bấm Tải lại để thử lại." : "Chưa có giao dịch phù hợp. Mô phỏng giao dịch ở SePay rồi bấm Tải lại."}</td></tr> : visible.map((transfer) => <Fragment key={transfer.id}>
          <tr className="align-top hover:bg-zinc-50 dark:hover:bg-zinc-900/50">
            <td className="px-4 py-4"><p className="font-mono text-xs">{transfer.externalId}</p><p className="mt-1 text-xs text-zinc-500">{new Date(transfer.transactionDate).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</p><p className="mt-1 text-xs text-zinc-500">{transfer.bankName} · {transfer.accountNumber}</p></td>
            <td className="max-w-sm break-words px-4 py-4"><p>{transfer.content || "Không có nội dung"}</p>{transfer.referenceCode && <p className="mt-1 font-mono text-xs text-zinc-500">Tham chiếu: {transfer.referenceCode}</p>}</td>
            <td className="px-4 py-4 text-right tabular-nums"><p className={`font-semibold ${transfer.transferType === "out" ? "text-red-600 dark:text-red-400" : ""}`}>{transfer.transferType === "out" ? "−" : transfer.transferType === "in" ? "+" : ""}{formatCurrency(BigInt(transfer.amount))}</p><p className="mt-1 text-xs text-zinc-500">{transfer.transferType === "out" ? "Tiền ra" : transfer.transferType === "in" ? "Tiền vào" : "Chưa xác định chiều"}</p></td>
            <td className="px-4 py-4">{transfer.invoiceId ? <Link href={`/finance/invoices/${encodeURIComponent(transfer.invoiceId)}`} className="text-brand-700 underline focus-visible:outline-brand-500 dark:text-brand-400">{transfer.invoiceNumber || transfer.invoiceId.slice(-8)}</Link> : "Chưa xác định"}</td>
            <td className="max-w-xs px-4 py-4"><span className={`inline-block whitespace-nowrap rounded-full px-2 py-1 text-xs font-medium ${transfer.status === "RECORDED" ? "bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-400" : transfer.status === "PENDING_MATCH" ? "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300" : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"}`}>{labels[transfer.status]}</span>{transfer.matchReason && <p className="mt-2 break-words text-xs text-zinc-500">{transfer.matchReason}</p>}</td>
            <td className="px-4 py-4 text-right">{transfer.status === "PENDING_MATCH" && setup?.canReconcile && <button type="button" onClick={() => setReconcilingId(transfer.id)} disabled={Boolean(reconcilingId)} aria-expanded={reconcilingId === transfer.id} aria-controls={`transfer-reconcile-${transfer.id}`} className={erpButtonClass("secondary", "sm")}>Đối soát</button>}</td>
          </tr>
          {reconcilingId === transfer.id && transfer.status === "PENDING_MATCH" && setup?.canReconcile && <tr><td colSpan={6} id={`transfer-reconcile-${transfer.id}`}><ReconcileTransferForm transfer={transfer} onClose={() => setReconcilingId(null)} onDone={() => { setReconcilingId(null); cache?.invalidate("finance", "calendar"); }} /></td></tr>}
        </Fragment>)}
      </tbody></table></div>
      <p className="border-t border-zinc-200 px-4 py-3 text-xs text-zinc-500 dark:border-zinc-800">Hiển thị tối đa 100 giao dịch gần nhất. Giao dịch chưa khớp chỉ được ghi thu sau khi người có quyền xác nhận đối soát.</p>
    </div>
  </div>;
}
