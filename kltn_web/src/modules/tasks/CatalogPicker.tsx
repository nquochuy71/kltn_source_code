"use client";

import { useEffect, useState, useTransition, useRef } from "react";
import { ListPlus, Search, Loader2, X, Check } from "lucide-react";
import { getActiveCatalogItems, addChecklistFromCatalog } from "./actions";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

type Item = {
  id: string;
  code: string;
  name: string;
  function: string;
  serviceLines: string[];
};

export function CatalogPicker({
  taskId,
  onAdded,
}: {
  taskId: string;
  onAdded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[] | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [fn, setFn] = useState("");
  const [pending, startTransition] = useTransition();
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || items) return;
    getActiveCatalogItems().then((res) => {
      if (res.ok) setItems((res.data as Item[]) ?? []);
    });
  }, [open, items]);

  const functions = items ? Array.from(new Set(items.map((i) => i.function))) : [];
  const ql = q.trim().toLowerCase();
  const filtered = (items ?? []).filter(
    (i) =>
      (!fn || i.function === fn) &&
      (!ql || i.name.toLowerCase().includes(ql) || i.code.toLowerCase().includes(ql)),
  );

  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) {
        n.delete(id);
      } else {
        n.add(id);
      }
      return n;
    });

  const handleSubmit = () => {
    if (!sel.size) return;
    startTransition(async () => {
      const res = await addChecklistFromCatalog(taskId, Array.from(sel));
      if (res.ok) {
        toast.success(`Đã thêm ${res.data?.count ?? sel.size} mục vào checklist`);
        setSel(new Set());
        setOpen(false);
        onAdded();
      } else {
        toast.error(res.error || "Không thể thêm mục checklist");
      }
    });
  };

  return (
    <div className="relative inline-block" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 dark:border-brand-800 bg-brand-50/70 dark:bg-brand-950/30 px-2.5 py-1 text-xs font-semibold text-brand-700 dark:text-brand-300 hover:bg-brand-100 dark:hover:bg-brand-950/60  transition-colors"
      >
        <ListPlus className="h-3.5 w-3.5" /> Thêm từ quy trình
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full z-50 mt-1.5 w-80 sm:w-96 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 shadow-xl animate-in fade-in zoom-in-95 duration-150">
            {/* Header filter */}
            <div className="space-y-2 border-b border-zinc-100 dark:border-zinc-800 pb-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                  Quy trình chuẩn (Mẫu)
                </span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded p-1 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Tìm đầu việc / mã…"
                  className="h-8 w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 pl-8 pr-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              {functions.length > 0 && (
                <select
                  value={fn}
                  onChange={(e) => setFn(e.target.value)}
                  className="h-7 w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 text-[11px] text-zinc-700 dark:text-zinc-300 focus:outline-none"
                >
                  <option value="">Tất cả bộ phận / nhóm</option>
                  {functions.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Danh sách items */}
            <ul className="max-h-56 overflow-y-auto py-1.5 space-y-1">
              {items == null && (
                <li className="flex items-center justify-center py-6 text-xs text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> Đang tải danh mục…
                </li>
              )}
              {items != null && filtered.length === 0 && (
                <li className="py-6 text-center text-xs text-zinc-400">
                  Không tìm thấy đầu việc phù hợp.
                </li>
              )}
              {filtered.map((i) => {
                const isChecked = sel.has(i.id);
                return (
                  <li key={i.id}>
                    <label
                      className={cn(
                        "flex cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-1.5 text-xs transition-colors",
                        isChecked
                          ? "bg-brand-50/70 dark:bg-brand-950/40 text-brand-900 dark:text-brand-100"
                          : "hover:bg-zinc-50 dark:hover:bg-zinc-800/60 text-zinc-700 dark:text-zinc-300",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggle(i.id)}
                        className="mt-0.5 h-3.5 w-3.5 rounded border-zinc-300 text-brand-600 focus:ring-brand-500 dark:border-zinc-700 dark:bg-zinc-800"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold truncate">
                          <span className="text-brand-600 dark:text-brand-400 font-mono mr-1">
                            [{i.code}]
                          </span>
                          {i.name}
                        </div>
                        <div className="text-[10px] text-zinc-400">{i.function}</div>
                      </div>
                    </label>
                  </li>
                );
              })}
            </ul>

            {/* Footer action */}
            <div className="flex items-center justify-between border-t border-zinc-100 dark:border-zinc-800 pt-2.5">
              <span className="text-[11px] text-zinc-500">
                Đã chọn <strong className="text-zinc-800 dark:text-zinc-200">{sel.size}</strong> mục
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  disabled={pending}
                  className="rounded-lg px-2.5 py-1 text-xs text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={pending || !sel.size}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-700  disabled:opacity-50"
                >
                  {pending && <Loader2 className="h-3 w-3 animate-spin" />}
                  <Check className="h-3.5 w-3.5" /> Thêm đã chọn
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
