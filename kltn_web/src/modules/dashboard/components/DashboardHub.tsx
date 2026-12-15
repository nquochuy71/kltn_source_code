"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  BarChart3,
  Bot,
  Calendar,
  Layers,
  LayoutGrid,
  Search,
  Star,
  Trash2,
  TrendingUp,
  ArrowRight,
} from "lucide-react";
import { toast } from "sonner";
import { toggleFavoriteDashboardAction, deleteDashboardAction } from "../dashboard-actions";
import type { DashboardConfig } from "../types";
import { erpButtonClass } from "@/components/ui/erp-button";

interface Props {
  initialDashboards: DashboardConfig[];
}

export function DashboardHub({ initialDashboards }: Props) {
  const [dashboards, setDashboards] = useState<DashboardConfig[]>(initialDashboards);
  const [searchQuery, setSearchQuery] = useState("");
  const [, startTransition] = useTransition();

  const query = searchQuery.trim();
  const searchTerm = query.toLowerCase();
  const filteredDashboards = searchTerm
    ? dashboards.filter((item) =>
        item.title.toLowerCase().includes(searchTerm) ||
        item.description?.toLowerCase().includes(searchTerm)
      )
    : dashboards;

  const handleToggleFavorite = (slug: string, currentFav: boolean) => {
    // Optimistic update
    setDashboards((prev) =>
      prev.map((d) => (d.slug === slug ? { ...d, isFavorite: !currentFav } : d))
    );

    startTransition(async () => {
      const res = await toggleFavoriteDashboardAction(slug, !currentFav);
      if (res.success) {
        toast.success(
          !currentFav ? "Đã ghim bảng điều khiển yêu thích" : "Đã bỏ ghim bảng điều khiển"
        );
      } else {
        // Revert on error
        setDashboards((prev) =>
          prev.map((d) => (d.slug === slug ? { ...d, isFavorite: currentFav } : d))
        );
        toast.error(res.error || "Không thể cập nhật trạng thái");
      }
    });
  };

  const handleDelete = async (slug: string, title: string) => {
    if (!confirm(`Bạn có chắc muốn xóa bảng điều khiển "${title}"?`)) return;

    startTransition(async () => {
      const res = await deleteDashboardAction(slug);
      if (res.success) {
        setDashboards((prev) => prev.filter((d) => d.slug !== slug));
        toast.success(`Đã xóa bảng điều khiển "${title}"`);
      } else {
        toast.error(res.error || "Không thể xóa bảng điều khiển");
      }
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-zinc-200 pb-6 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800">
        <Link href="/assistant" className={erpButtonClass("primary", "md", "shrink-0 self-start sm:self-auto")}>
          <Bot className="h-4 w-4" />
          Tạo Dashboard bằng AI
        </Link>

        <div className="relative w-full min-w-0 sm:w-72">
          <Search aria-hidden="true" className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Tìm bảng điều khiển"
            placeholder="Tìm theo tên dashboard..."
            className="w-full rounded-lg border border-zinc-200 bg-white pl-9 pr-3.5 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
          />
        </div>
      </div>

      {/* Dashboard Grid */}
      {filteredDashboards.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-white p-12 text-center dark:border-zinc-800 dark:bg-zinc-950">
          <LayoutGrid className="mb-3 h-6 w-6 text-zinc-400" />
          <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            {query ? "Không tìm thấy bảng điều khiển" : "Chưa có bảng điều khiển"}
          </h3>
          <p className="mt-1 max-w-sm text-xs text-zinc-500 dark:text-zinc-400">
            {query
              ? `Không có kết quả cho từ khóa "${query}".`
              : "Bạn có thể yêu cầu AI tạo bảng điều khiển."}
          </p>
          <Link
            href="/assistant"
            className={erpButtonClass("primary", "sm", "mt-4")}
          >
            <Bot className="h-3.5 w-3.5" />
            Yêu cầu AI tạo Dashboard
          </Link>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredDashboards.map((dash) => {
            const widgetCounts = {
              metrics: dash.widgets.filter((w) => w.type === "metric").length,
              charts: dash.widgets.filter((w) => w.type.includes("chart")).length,
              tables: dash.widgets.filter((w) => w.type === "table").length,
            };

            return (
              <div
                key={dash.id}
                className="group relative flex flex-col justify-between overflow-hidden rounded-lg border border-zinc-200 bg-white p-5 transition-colors hover:border-brand-300 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-zinc-700"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <Link href={`/dashboards/${dash.slug}`} className="min-w-0 flex-1">
                      <h3 className="line-clamp-2 text-base font-bold text-zinc-900 transition-colors group-hover:text-brand-600 dark:text-zinc-50 dark:group-hover:text-brand-400">
                        {dash.title}
                      </h3>
                    </Link>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleToggleFavorite(dash.slug, dash.isFavorite)}
                        className={`rounded-lg p-1.5 text-zinc-400 hover:text-amber-500 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition ${
                          dash.isFavorite ? "text-amber-500 fill-amber-500" : ""
                        }`}
                        title={dash.isFavorite ? "Bỏ ghim" : "Ghim yêu thích"}
                      >
                        <Star className={`h-4 w-4 ${dash.isFavorite ? "fill-amber-400 text-amber-400" : ""}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDelete(dash.slug, dash.title)}
                        className="rounded-lg p-1.5 text-zinc-400 hover:text-red-500 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition"
                        title="Xóa dashboard"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2 leading-relaxed min-h-[32px]">
                    {dash.description || "Bảng điều khiển động được tạo tự động bởi AI."}
                  </p>

                  {/* Widget breakdown tags */}
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {widgetCounts.metrics > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
                        <TrendingUp className="h-3 w-3" /> {widgetCounts.metrics} Chỉ số KPI
                      </span>
                    )}
                    {widgetCounts.charts > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
                        <BarChart3 className="h-3 w-3" /> {widgetCounts.charts} Biểu đồ
                      </span>
                    )}
                    {widgetCounts.tables > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
                        <Layers className="h-3 w-3" /> {widgetCounts.tables} Bảng dữ liệu
                      </span>
                    )}
                  </div>
                </div>

                {/* Footer Action */}
                <div className="mt-5 pt-3.5 border-t border-zinc-100 dark:border-zinc-800/70 flex items-center justify-between">
                  <span className="text-[10px] text-zinc-400 flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    {new Date(dash.updatedAt).toLocaleDateString("vi-VN")}
                  </span>

                  <Link
                    href={`/dashboards/${dash.slug}`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-300"
                  >
                    Mở bảng điều khiển
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
