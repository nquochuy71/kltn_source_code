"use client";

import { useEffect } from "react";
import Form from "next/form";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import { SERVICE_STATUS_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ServiceStatus } from "@prisma/client";

export const CUSTOMERS_LIST_QUERY_KEY = "customers:listQuery";

const fieldCls = "h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-sm focus-visible:border-brand-500 focus-visible:outline-none dark:border-zinc-800 dark:bg-zinc-950";

export function CustomerFilters({
  assignees,
  canViewAll,
  hasSubordinates,
}: {
  assignees: { id: string; name: string }[];
  canViewAll?: boolean;
  hasSubordinates?: boolean;
}) {
  const pathname = usePathname();
  const sp = useSearchParams();
  const router = useRouter();

  const q = sp.get("q") ?? "";
  const status = sp.get("status") ?? "";
  const assignee = sp.get("assignee") ?? "";
  const scope = sp.get("scope") ?? "";
  const active = !!(q || status || assignee || scope);

  useEffect(() => {
    try { sessionStorage.setItem(CUSTOMERS_LIST_QUERY_KEY, sp.toString()); } catch { /* ignore */ }
  }, [sp]);

  function setParam(patch: Record<string, string>) {
    const p = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    p.delete("page");
    p.delete("detail");
    router.push(`${pathname}?${p.toString()}`);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Form action={pathname} className="relative min-w-0 flex-1 sm:max-w-xs">
        {status && <input type="hidden" name="status" value={status} />}
        {assignee && <input type="hidden" name="assignee" value={assignee} />}
        {scope && <input type="hidden" name="scope" value={scope} />}
        {sp.get("sort") && <input type="hidden" name="sort" value={sp.get("sort")!} />}
        {sp.get("dir") && <input type="hidden" name="dir" value={sp.get("dir")!} />}
        {sp.get("size") && <input type="hidden" name="size" value={sp.get("size")!} />}
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
        <input
          key={q}
          name="q"
          defaultValue={q}
          placeholder="Tìm tên / MST / Mã định danh / Mã KH…"
          className="h-9 w-full rounded-lg border border-zinc-200 bg-white pl-8 pr-3 text-sm focus-visible:border-brand-500 focus-visible:outline-none dark:border-zinc-800 dark:bg-zinc-950"
        />
      </Form>

      {(canViewAll || hasSubordinates) && (
        <select
          value={scope}
          onChange={(e) => setParam({ scope: e.target.value })}
          className={cn(fieldCls, scope && "border-brand-300 bg-brand-50/50 font-medium text-brand-700 dark:border-brand-900/50 dark:bg-brand-950/20 dark:text-brand-400")}
        >
          <option value="">{canViewAll ? "Toàn công ty" : "Tất cả trong phạm vi"}</option>
          <option value="MINE">Khách của tôi</option>
          {hasSubordinates && <option value="TEAM">Khách của nhóm/cấp dưới</option>}
        </select>
      )}

      <select
        value={status}
        onChange={(e) => setParam({ status: e.target.value })}
        className={cn(fieldCls, status && "border-brand-300 bg-brand-50/50 font-medium text-brand-700 dark:border-brand-900/50 dark:bg-brand-950/20 dark:text-brand-400")}
      >
        <option value="">Mọi trạng thái</option>
        {(Object.keys(SERVICE_STATUS_LABEL) as ServiceStatus[]).map((s) => (
          <option key={s} value={s}>{SERVICE_STATUS_LABEL[s]}</option>
        ))}
      </select>

      <select
        value={assignee}
        onChange={(e) => setParam({ assignee: e.target.value })}
        className={cn(fieldCls, "max-w-[12rem]", assignee && "border-brand-300 bg-brand-50/50 font-medium text-brand-700 dark:border-brand-900/50 dark:bg-brand-950/20 dark:text-brand-400")}
      >
        <option value="">Mọi phụ trách</option>
        {assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>

      {active && (
        <button onClick={() => router.push(pathname)} className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-2.5 text-sm text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200">
          <X className="h-4 w-4" /> Xóa
        </button>
      )}
    </div>
  );
}
