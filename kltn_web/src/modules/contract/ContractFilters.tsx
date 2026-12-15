"use client";

import Form from "next/form";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import { CONTRACT_STATUS_LABEL } from "./constants";

export function ContractFilters() {
  const pathname = usePathname();
  const sp = useSearchParams();
  const router = useRouter();
  
  const q = sp.get("q") ?? "";
  const status = sp.get("status") ?? "";
  const type = sp.get("type") ?? "";
  const active = !!(q || status || type);

  const setParam = (patch: Record<string, string>) => {
    const p = new URLSearchParams(sp.toString());
    p.set("page", "1");
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    router.push(`${pathname}?${p.toString()}`);
  };

  const sel = "h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-sm text-zinc-800 focus-visible:border-brand-500 focus-visible:outline-none dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Form action={pathname} className="relative w-full sm:w-auto sm:min-w-[220px] sm:flex-1 sm:max-w-sm">
        {[...sp.entries()].filter(([k]) => k !== "q" && k !== "page").map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
        <input
          key={q}
          name="q"
          defaultValue={q}
          placeholder="Tìm số HĐ / khách hàng…"
          className="h-9 w-full rounded-lg border border-zinc-200 bg-white pl-8 pr-3 text-sm focus-visible:border-brand-500 focus-visible:outline-none dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
        />
      </Form>
      <select value={status} onChange={(e) => setParam({ status: e.target.value })} className={sel} aria-label="Trạng thái">
        <option value="">Mọi trạng thái</option>
        {Object.entries(CONTRACT_STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      <select value={type} onChange={(e) => setParam({ type: e.target.value })} className={sel} aria-label="Loại">
        <option value="">Mọi loại</option>
        <option value="DINH_KY">Định kỳ</option>
        <option value="VU_VIEC">Vụ việc</option>
      </select>
      {active && (
        <button onClick={() => router.push(pathname)} className="inline-flex h-9 items-center gap-1 rounded-lg px-2.5 text-sm text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200">
          <X className="h-4 w-4" /> Xóa lọc
        </button>
      )}
    </div>
  );
}
