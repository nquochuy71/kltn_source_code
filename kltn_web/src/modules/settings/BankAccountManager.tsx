"use client";

import { useState, useTransition } from "react";
import { Landmark, Plus } from "lucide-react";
import { toast } from "sonner";
import type { BankAccount } from "@prisma/client";
import { banks } from "@/lib/finance/vietqr";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { erpButtonClass } from "@/components/ui/erp-button";
import { mutateBankAccount } from "./bank-account-actions";

const field = "mt-1 block w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus-visible:border-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500/20";

export function BankAccountManager({ accounts }: { accounts: BankAccount[] }) {
  const [editing, setEditing] = useState<BankAccount | "new" | null>(null);
  const [removing, setRemoving] = useState<BankAccount | null>(null);
  const [pending, startTransition] = useTransition();
  const account = editing === "new" ? null : editing;
  const mutate = (input: unknown) => startTransition(async () => {
    const result = await mutateBankAccount(input);
    if (result.error) toast.error(result.error);
    else {
      setEditing(null);
      setRemoving(null);
      toast.success("Đã cập nhật tài khoản ngân hàng.");
    }
  });

  return (
    <section className="min-w-0 space-y-4 rounded-xl border border-zinc-200 bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3"><Landmark className="mt-1 size-5 shrink-0 text-brand-700" aria-hidden="true" /><div><h2 className="text-base font-semibold">Tài khoản nhận thanh toán</h2><p className="mt-1 text-sm text-zinc-500">Quản lý tài khoản chuyển khoản dùng trên báo giá.</p></div></div>
        <button className={erpButtonClass()} onClick={() => setEditing("new")}><Plus className="size-4" aria-hidden="true" />Thêm tài khoản</button>
      </div>
      {accounts.length === 0 && <p className="text-sm text-zinc-500">Chưa có tài khoản ngân hàng.</p>}
      {accounts.map((entry) => (
        <div key={entry.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-sm">
          <div className="min-w-0">
            <p className="font-semibold">{entry.name}{entry.name !== entry.bankName && ` · ${entry.bankName}`}</p>
            <p className="mt-1 break-words text-zinc-700"><span className="font-semibold tabular-nums">{entry.accountNumber}</span> · {entry.accountHolder}</p>
            <p className="mt-1 text-xs text-zinc-500">{[entry.bankBranch, entry.accountType === "COMPANY" ? "Công ty" : "Cá nhân"].filter(Boolean).join(" · ")}</p>
            <div className="mt-2 flex flex-wrap gap-2"><span className="rounded-full bg-white px-2 py-1 text-xs font-medium text-zinc-700">{entry.active ? "Đang dùng" : "Tạm tắt"}</span>{entry.isDefault && <span className="rounded-full bg-brand-50 px-2 py-1 text-xs font-semibold text-brand-700">Mặc định</span>}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            {entry.active && !entry.isDefault && <button className={erpButtonClass("secondary")} disabled={pending} onClick={() => mutate({ type: "default", id: entry.id })}>Đặt mặc định</button>}
            <button className={erpButtonClass("secondary")} disabled={pending} onClick={() => setEditing(entry)}>Sửa</button>
            <button className={erpButtonClass("neutral")} disabled={pending} onClick={() => setRemoving(entry)}>Xóa</button>
          </div>
        </div>
      ))}
      <Sheet open={editing !== null} onOpenChange={(open) => { if (!open && !pending) setEditing(null); }}>
        <SheetContent side="bottom" className="mx-auto flex max-w-2xl flex-col overflow-hidden border border-zinc-200 bg-white">
          <header className="shrink-0 border-b border-zinc-200 px-5 py-4 pr-12"><SheetTitle>{account ? "Sửa tài khoản ngân hàng" : "Thêm tài khoản ngân hàng"}</SheetTitle><p className="mt-1 text-sm text-zinc-500">Thông tin này sẽ hiển thị khi chọn tài khoản trên báo giá.</p></header>
          <form key={account?.id ?? "new"} className="flex min-h-0 flex-col" onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            mutate({
              type: "save",
              id: account?.id,
              data: {
                name: form.get("name"), bankBin: form.get("bankBin"), accountType: form.get("accountType"),
                accountNumber: form.get("accountNumber"), accountHolder: form.get("accountHolder"),
                bankBranch: form.get("bankBranch"), active: form.has("active"), isDefault: form.has("isDefault"),
              },
            });
          }}>
            <div className="grid min-h-0 gap-4 overflow-y-auto px-5 py-4 text-sm font-medium text-zinc-700 sm:grid-cols-2">
            <label className="sm:col-span-2">Tên gợi nhớ<input className={field} name="name" defaultValue={account?.name} required maxLength={100} /></label>
            <label>Ngân hàng
              <select name="bankBin" defaultValue={account?.bankBin} className={field}>
                {banks.map(([bin, name]) => <option key={bin} value={bin}>{name} · {bin}</option>)}
              </select>
            </label>
            <label>Loại tài khoản
              <select name="accountType" defaultValue={account?.accountType} className={field}>
                <option value="COMPANY">Công ty</option><option value="PERSONAL">Cá nhân</option>
              </select>
            </label>
            <label>Số tài khoản<input className={field} name="accountNumber" defaultValue={account?.accountNumber} required inputMode="numeric" pattern="[0-9]{4,20}" /></label>
            <label>Chủ tài khoản<input className={field} name="accountHolder" defaultValue={account?.accountHolder} required maxLength={120}  /></label>
            <label>Chi nhánh<input className={field} name="bankBranch" defaultValue={account?.bankBranch ?? ""} maxLength={150} /></label>
            <div className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3 sm:col-span-2">
            <label className="flex items-center gap-2"><input className="size-4 accent-brand-600" name="active" type="checkbox" defaultChecked={account?.active ?? true} /> Đang dùng</label>
            <label className="flex items-center gap-2"><input className="size-4 accent-brand-600" name="isDefault" type="checkbox" defaultChecked={account?.isDefault} /> Đặt mặc định cho báo giá</label>
            </div></div><footer className="flex shrink-0 justify-end gap-2 border-t border-zinc-200 px-5 py-3"><button type="button" className={erpButtonClass("secondary")} disabled={pending} onClick={() => setEditing(null)}>Hủy</button><button className={erpButtonClass()} type="submit" disabled={pending}>{pending ? "Đang lưu…" : "Lưu tài khoản"}</button></footer>
          </form>
        </SheetContent>
      </Sheet>
      <Sheet open={removing !== null} onOpenChange={(open) => { if (!open && !pending) setRemoving(null); }}>
        <SheetContent side="bottom" className="mx-auto max-w-md space-y-4 border border-zinc-200 bg-white p-5">
          <SheetTitle>Xóa tài khoản ngân hàng</SheetTitle>
          <p>Xóa tài khoản {removing?.name} khỏi danh mục nhận thanh toán?</p>
          <div className="flex justify-end gap-2">
            <button className={erpButtonClass("secondary")} disabled={pending} onClick={() => setRemoving(null)}>Hủy</button>
            <button className={erpButtonClass("danger")} disabled={pending} onClick={() => removing && mutate({ type: "delete", id: removing.id })}>Xác nhận xóa</button>
          </div>
        </SheetContent>
      </Sheet>
    </section>
  );
}
