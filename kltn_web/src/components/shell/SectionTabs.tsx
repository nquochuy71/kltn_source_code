"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type SectionTab = { href: string; label: string; exact?: boolean; match?: string[] };

export function SectionTabs({
  tabs,
  badges,
}: {
  tabs: SectionTab[];
  badges?: Record<string, number>;
}) {
  const pathname = usePathname();
  return (
    <nav className="-mb-px flex gap-1 overflow-x-auto border-b border-zinc-200 dark:border-zinc-800">
      {tabs.map((t) => {
        const active =
          (t.exact ? pathname === t.href : pathname.startsWith(t.href)) ||
          (t.match?.some((m) => pathname.startsWith(m)) ?? false);
        const badge = badges?.[t.href];
        return (
          <Link
            key={t.href}
            href={t.href}
            className={cn(
              "-mb-px inline-flex items-center whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors",
              active
                ? "border-brand-500 text-brand-600 dark:text-brand-400"
                : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200",
            )}
          >
            {t.label}
            {badge != null && badge > 0 && (
              <span className="ml-1.5 rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">
                {badge}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
