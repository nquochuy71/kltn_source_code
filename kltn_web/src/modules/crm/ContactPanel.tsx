"use client";

import { useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { useToastAction } from "@/lib/use-action";
import { ConfirmButton } from "@/components/common/ConfirmButton";
import { addContact, removeContact } from "./customerActions";

type Contact = { id: string; name: string | null; title: string | null; phone: string | null; email: string | null; note: string | null; isPrimary: boolean };

export function ContactPanel({ customerId, contacts, canManage, bare = false }: { customerId: string; contacts: Contact[]; canManage: boolean; bare?: boolean }) {
  const [open, setOpen] = useState(false);
  const { run, pending } = useToastAction();
  const ref = useRef<HTMLFormElement>(null);

  const inputCls = "rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none dark:text-zinc-50";

  return (
    <div className={bare ? "" : "rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 "}>
      {!bare && <h2 className="mb-4 text-base font-bold text-zinc-900 dark:text-zinc-50">Người liên hệ</h2>}
      <ul className="space-y-3.5">
        {contacts.map((ct) => (
          <li key={ct.id} className="flex items-start justify-between gap-2 text-sm pb-3 border-b border-zinc-100 dark:border-zinc-800 last:border-0 last:pb-0">
            <div className="min-w-0">
              <div className="font-semibold text-zinc-800 dark:text-zinc-200">
                {ct.name ?? "(Chưa rõ tên)"}
                {ct.isPrimary && <span className="ml-2 rounded-lg bg-brand-50 dark:bg-brand-950/20 px-2 py-0.5 text-[10px] font-bold text-brand-600 dark:text-brand-400 border border-brand-200/50">Chính</span>}
              </div>
              <div className="text-zinc-500 text-xs mt-0.5">{[ct.title, ct.phone, ct.email].filter(Boolean).join(" · ") || "—"}</div>
              {ct.note && <div className="text-xs text-zinc-400 mt-1 italic">{ct.note}</div>}
            </div>
            {canManage && (
              <ConfirmButton
                title="Xoá người liên hệ?"
                description={`Xoá liên hệ "${ct.name ?? ""}".`}
                confirmLabel="Xoá"
                onConfirm={() => run(() => removeContact(customerId, ct.id), { success: "Đã xoá liên hệ" })}
                className="shrink-0 rounded-lg p-1.5 text-zinc-400 hover:bg-red-50 dark:hover:bg-red-950/20 hover:text-red-600 transition-colors"
              >
                <Trash2 className="h-4 w-4" />
              </ConfirmButton>
            )}
          </li>
        ))}
        {contacts.length === 0 && <li className="text-sm text-zinc-400 py-2">Chưa có người liên hệ</li>}
      </ul>

      {canManage && (
        <div className="mt-4">
          {!open ? (
            <button onClick={() => setOpen(true)} className="rounded-lg border border-dashed border-brand-300 hover:border-brand-500 px-4 py-2.5 text-xs font-semibold text-brand-600 hover:text-brand-700 transition-colors">+ Thêm người liên hệ</button>
          ) : (
            <form
              ref={ref}
              action={(fd) => run(() => addContact(customerId, fd), { success: "Đã thêm liên hệ", onSuccess: () => { ref.current?.reset(); setOpen(false); } })}
              className="space-y-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 p-4 bg-zinc-50/50 dark:bg-zinc-900/10"
            >
              <div className="grid grid-cols-2 gap-2">
                <input name="name" placeholder="Tên — VD: Chị Mai" className={inputCls} autoFocus />
                <input name="title" placeholder="Chức vụ (Kế toán/GĐ)" className={inputCls} />
                <input name="phone" placeholder="Điện thoại / Zalo" className={inputCls} />
                <input name="email" type="email" placeholder="Email" className={inputCls} />
              </div>
              <label className="flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400 select-none cursor-pointer">
                <input type="checkbox" name="isPrimary" className="h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500" /> Đặt làm liên hệ chính
              </label>
              <div className="flex gap-2">
                <button disabled={pending} className="rounded-lg bg-brand-500 hover:bg-brand-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">Lưu</button>
                <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-4 py-2 text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900">Hủy</button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
