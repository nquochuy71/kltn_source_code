"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useIsMobile } from "@/lib/use-mobile";
import { cn } from "@/lib/utils";

const CARD = "rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 ";

export function CollapsibleSection({
  title,
  count,
  extra,
  defaultOpen = false,
  className,
  children,
}: {
  title: string;
  count?: number;
  extra?: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(defaultOpen);

  if (!isMobile) {
    return (
      <div className={cn(CARD, "p-6", className)}>
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="font-bold text-zinc-900 dark:text-zinc-50">
            {title}
            {count != null && <span className="ml-1 text-sm font-normal text-zinc-400">({count})</span>}
          </h2>
          {extra}
        </div>
        {children}
      </div>
    );
  }

  return (
    <div className={cn(CARD, "overflow-hidden", className)}>
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-4 py-3 text-left">
        <h2 className="font-bold text-zinc-900 dark:text-zinc-50">{title}</h2>
        {count != null && <span className="rounded-md bg-zinc-100 dark:bg-zinc-800 px-1.5 text-xs text-zinc-500">{count}</span>}
        <ChevronDown className={cn("ml-auto h-4 w-4 shrink-0 text-zinc-400 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="border-t border-zinc-100 dark:border-zinc-800 p-4">
          {extra && <div className="mb-3">{extra}</div>}
          {children}
        </div>
      )}
    </div>
  );
}
