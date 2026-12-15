"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, AlertTriangle, Layers } from "lucide-react";
import { MonthField } from "@/components/ui/date-field";

interface CategoryChip {
  id: string;
  name: string;
  code: string;
}

interface WorkTabsProps {
  categories: CategoryChip[];
  period?: string;
  selectedCategoryId: string;
  stats: {
    total: number;
    done: number;
    doing: number;
    waiting: number;
    stuck: number;
    reviewCount?: number;
  };
}

export function WorkTabs({
  categories,
  period,
  selectedCategoryId,
  stats,
}: WorkTabsProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const handlePeriodChange = (val: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (val) {
      params.set("period", val);
    } else {
      params.delete("period");
    }
    router.push(params.size ? `/work?${params}` : "/work");
  };

  const handleCategorySelect = (catId: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (catId === "ALL") {
      params.delete("category");
    } else {
      params.set("category", catId);
    }
    router.push(params.size ? `/work?${params}` : "/work");
  };

  return (
    <div className="space-y-4">
      {/* Top Action Bar & Period Picker */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-zinc-900 p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 ">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2 bg-zinc-50 dark:bg-zinc-800/60 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700">
            <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">Kỳ làm việc:</span>
            <MonthField
              value={period ?? ""}
              placeholder={period ?? "Tất cả kỳ"}
              onChange={handlePeriodChange}
              className="w-32"
            />
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={() => handleCategorySelect("ALL")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                selectedCategoryId === "ALL" || !selectedCategoryId
                  ? "bg-brand-500 text-white  "
                  : "bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-700"
              }`}
            >
              Tất cả danh mục ({stats.total})
            </button>
            {categories.map((cat) => {
              const isSelected = selectedCategoryId === cat.id;
              return (
                <button
                  key={cat.id}
                  onClick={() => handleCategorySelect(cat.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
                    isSelected
                      ? "bg-brand-500 text-white  "
                      : "bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-700"
                  }`}
                >
                  <Layers className="h-3.5 w-3.5 opacity-70" />
                  <span>{cat.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Action quick links */}
        <div className="flex items-center gap-2">
          <Link
            href="/work/review"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-brand-200 dark:border-brand-900/50 dark:bg-brand-950/20 text-brand-600 dark:text-brand-400 text-xs font-semibold hover:bg-brand-100/50 transition-colors"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Hàng chờ duyệt</span>
            {Boolean(stats.reviewCount && stats.reviewCount > 0) && (
              <span className="ml-0.5 inline-flex items-center justify-center px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-red-500 text-white animate-pulse">
                {stats.reviewCount}
              </span>
            )}
          </Link>
          <Link
            href="/work/stuck"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/50 dark:bg-red-950/20 text-red-600 dark:text-red-400 text-xs font-semibold hover:bg-red-100/50 transition-colors"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>Vướng mắc</span>
            {stats.stuck > 0 && (
              <span className="ml-0.5 inline-flex items-center justify-center px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-red-600 text-white">
                {stats.stuck}
              </span>
            )}
          </Link>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 text-center ">
          <div className="text-2xl font-bold text-brand-600 dark:text-brand-400 font-mono">{stats.total}</div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">Tổng đầu việc</div>
        </div>
        <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 text-center ">
          <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 font-mono">{stats.done}</div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">Đã hoàn thành</div>
        </div>
        <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 text-center ">
          <div className="text-2xl font-bold text-blue-600 dark:text-blue-400 font-mono">{stats.doing}</div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">Đang thực hiện</div>
        </div>
        <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 text-center ">
          <div className="text-2xl font-bold text-amber-600 dark:text-amber-400 font-mono">{stats.waiting}</div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">Chờ tài liệu KH</div>
        </div>
      </div>
    </div>
  );
}
