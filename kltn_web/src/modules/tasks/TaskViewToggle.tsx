"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { LayoutGrid, Table2 } from "lucide-react";
import { cn } from "@/lib/utils";

/// Chuyển Kanban ⇄ Bảng, giữ nguyên các tham số lọc khác.
export function TaskViewToggle({ view }: { view: "board" | "table" }) {
  const pathname = usePathname();
  const sp = useSearchParams();

  const href = (v: "board" | "table") => {
    const p = new URLSearchParams(sp.toString());
    p.set("view", v);
    if (v === "board") p.delete("page"); // board không phân trang
    return `${pathname}?${p.toString()}`;
  };

  const items = [
    { v: "board" as const, label: "Kanban", Icon: LayoutGrid },
    { v: "table" as const, label: "Bảng", Icon: Table2 },
  ];

  return (
    <div className="inline-flex rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-0.5 ">
      {items.map(({ v, label, Icon }) => (
        <Link
          key={v}
          href={href(v)}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
            view === v
              ? "bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-400 font-semibold"
              : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100",
          )}
        >
          <Icon className="h-4 w-4" /> <span className="hidden sm:inline">{label}</span>
        </Link>
      ))}
    </div>
  );
}
