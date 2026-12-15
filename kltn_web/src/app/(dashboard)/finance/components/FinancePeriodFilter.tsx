"use client";

import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { MonthField } from "@/components/ui/date-field";
import { APP_UI } from "@/lib/app-ui";

export function FinancePeriodFilter({ period }: { period: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex items-center gap-2" aria-busy={pending}>
      <label htmlFor="finance-period" className="text-xs font-semibold text-zinc-500">{APP_UI.financePeriod.label}:</label>
      <MonthField
        id="finance-period"
        value={period}
        required
        disabled={pending}
        align="right"
        onChange={(next) => {
          if (next === period) return;
          const params = new URLSearchParams(searchParams.toString());
          params.set("period", next);
          startTransition(() => router.replace(`${pathname}?${params.toString()}`, { scroll: false }));
        }}
      />
      {pending && <span role="status" className="text-xs text-zinc-500">Đang tải...</span>}
    </div>
  );
}
