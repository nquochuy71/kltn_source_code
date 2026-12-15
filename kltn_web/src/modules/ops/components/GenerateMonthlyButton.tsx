"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { generateMonthlyTasksAction } from "../actions";
import { toast } from "sonner";
import { CalendarPlus } from "lucide-react";
import { MonthField } from "@/components/ui/date-field";

export function GenerateMonthlyButton({ defaultPeriod }: { defaultPeriod: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [period, setPeriod] = useState(defaultPeriod);

  const handleGenerate = () => {
    if (!period) return;
    startTransition(async () => {
      const res = await generateMonthlyTasksAction(period);
      if (res.success) {
        toast.success(`Đã sinh công việc kỳ ${period} thành công!`);
        router.refresh();
      } else {
        toast.error(res.error || "Không thể sinh công việc");
      }
    });
  };

  return (
    <div className="inline-flex items-center gap-1.5">
      <MonthField
        value={period}
        onChange={setPeriod}
        className="w-[125px]"
      />
      <button
        type="button"
        disabled={pending || !period}
        onClick={handleGenerate}
        className="inline-flex items-center gap-1 rounded-lg bg-brand-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-50 "
      >
        <CalendarPlus className="h-3.5 w-3.5" />
        <span>{pending ? "Đang sinh…" : "Sinh việc tháng"}</span>
      </button>
    </div>
  );
}
