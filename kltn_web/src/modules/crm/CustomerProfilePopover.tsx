"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { IdCard, Mail, Phone, UserRound } from "lucide-react";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { cn } from "@/lib/utils";

type CustomerQuickInfo = {
  id?: string | null;
  name: string;
  phone?: string | null;
  email?: string | null;
  taxCode?: string | null;
};

export function CustomerProfilePopover({ customer, children, className }: {
  customer: CustomerQuickInfo;
  children: React.ReactNode;
  className?: string;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event.type === "scroll" && event.target instanceof Node && card.current?.contains(event.target)) return;
      if (card.current?.matches(":popover-open")) card.current.hidePopover();
    };
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  function toggle(event: React.MouseEvent) {
    event.stopPropagation();
    const popup = card.current;
    const button = trigger.current;
    if (!popup || !button) return;
    if (popup.matches(":popover-open")) { popup.hidePopover(); return; }
    const anchor = button.getBoundingClientRect();
    const width = Math.min(304, window.innerWidth - 24);
    popup.style.width = `${width}px`;
    popup.style.maxHeight = `${window.innerHeight - 24}px`;
    popup.showPopover();
    const height = popup.getBoundingClientRect().height;
    const top = anchor.bottom + 8 + height <= window.innerHeight - 12 ? anchor.bottom + 8 : anchor.top - height - 8;
    popup.style.top = `${Math.max(12, Math.min(top, window.innerHeight - height - 12))}px`;
    popup.style.left = `${Math.max(12, Math.min(anchor.left, window.innerWidth - width - 12))}px`;
  }

  return <>
    <button ref={trigger} type="button" onClick={toggle} aria-expanded={open} aria-controls={id} aria-haspopup="dialog"
      className={cn("inline-flex min-w-0 cursor-pointer items-center gap-1 text-left hover:underline focus-visible:rounded focus-visible:outline-2 focus-visible:outline-brand-500", className)}>
      {children}
    </button>
    <div ref={card} id={id} popover="auto" role="dialog" aria-label={`Thông tin khách hàng ${customer.name}`}
      onToggle={(event) => setOpen(event.newState === "open")} onClick={(event) => event.stopPropagation()}
      className="fixed m-0 overflow-y-auto rounded-lg border border-zinc-300 bg-white p-4 text-left text-sm text-zinc-900 shadow-xl">
      <div className="flex items-start gap-3">
        <UserAvatar name={customer.name} className="h-12 w-12 text-sm" imageSizes="48px" />
        <div className="min-w-0 flex-1 space-y-2">
          <p className="break-words font-bold text-zinc-950">{customer.name}</p>
          <p className="flex items-start gap-1.5 text-xs text-zinc-500">
            <Phone className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
            {customer.phone ? <a href={`tel:${customer.phone}`} className="break-all hover:underline" aria-label={`Số điện thoại ${customer.phone}`}>{customer.phone}</a> : <span>SĐT: Chưa cập nhật</span>}
          </p>
          <p className="flex items-start gap-1.5 text-xs text-zinc-500">
            <Mail className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
            {customer.email ? <a href={`mailto:${customer.email}`} className="break-all hover:underline" aria-label={`Email ${customer.email}`}>{customer.email}</a> : <span>Email: Chưa cập nhật</span>}
          </p>
          <p className="flex items-start gap-1.5 text-xs text-zinc-500">
            <IdCard className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="break-all">MST: {customer.taxCode || "Chưa cập nhật"}</span>
          </p>
        </div>
      </div>
      {customer.id && <div className="mt-4 flex justify-end border-t border-zinc-200 pt-3">
        <Link href={`/customers/${encodeURIComponent(customer.id)}`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 hover:border-brand-500 hover:text-brand-700 focus-visible:outline-brand-500">
          <UserRound className="h-3.5 w-3.5" aria-hidden="true" /> Xem hồ sơ
        </Link>
      </div>}
    </div>
  </>;
}
