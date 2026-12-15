import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getActor } from "@/lib/actor";
import { getDashboardDetailsAction } from "@/modules/dashboard/dashboard-actions";
import { dashboardFilterValuesSchema, dashboardRowSelectionSchema } from "@/modules/dashboard/table-service";
import { dashboardDetailHref, type DashboardRowSelection, type DetailSelection } from "@/modules/dashboard/detail-links";
import { DataTableWidget } from "@/modules/dashboard/components/widgets/DataTableWidget";
import { WidgetErrorState } from "@/modules/dashboard/components/widgets/WidgetErrorState";

export default async function DashboardDetailsPage({ params, searchParams }: { params: Promise<{ slug: string; widgetId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!await getActor()) redirect("/login");
  const { slug, widgetId } = await params;
  const search = await searchParams;
  let parsed: { filters: Record<string, string | number | boolean>; selection: DetailSelection; row?: DashboardRowSelection } | undefined;
  try {
    if (search.filters !== undefined && (typeof search.filters !== "string" || search.filters.length > 10_000)) throw new Error("Invalid filters");
    if (search.category !== undefined && (typeof search.category !== "string" || search.category.length > 1_000)) throw new Error("Invalid category");
    if (search.series !== undefined && (typeof search.series !== "string" || search.series.length > 100)) throw new Error("Invalid series");
    if (search.tableFilters !== undefined && (typeof search.tableFilters !== "string" || search.tableFilters.length > 10_000)) throw new Error("Invalid table filters");
    if (search.row !== undefined && (typeof search.row !== "string" || search.row.length > 10_000)) throw new Error("Invalid row");
    const raw = search.filters ? JSON.parse(search.filters as string) : {};
    const filters = dashboardFilterValuesSchema.parse(raw);
    const selection: DetailSelection = {
      ...(search.category ? { category: JSON.parse(search.category as string) } : {}),
      ...(typeof search.series === "string" ? { seriesKey: search.series } : {}),
      ...(search.tableFilters ? { tableFilters: dashboardFilterValuesSchema.parse(JSON.parse(search.tableFilters as string)) } : {}),
    };
    const row = search.row !== undefined ? dashboardRowSelectionSchema.parse(JSON.parse(search.row as string)) : undefined;
    parsed = { filters, selection, row };
  } catch { /* Invalid URL values must not broaden the source query. */ }
  if (!parsed) return <WidgetErrorState message="Liên kết dữ liệu chi tiết không hợp lệ." />;
  const { filters, selection, row } = parsed;
  const response = await getDashboardDetailsAction(slug, widgetId, {}, filters, selection, row);
  const backHref = row?.fromDetails ? dashboardDetailHref(slug, widgetId, filters, selection) : `/dashboards/${encodeURIComponent(slug)}`;
  return <div className="space-y-5">
      <Link href={backHref} className="inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-brand-600"><ArrowLeft className="h-4 w-4" />{row?.fromDetails ? "Quay lại bảng chi tiết" : "Quay lại dashboard"}</Link>
      <h1 className="text-2xl font-semibold">Dữ liệu chi tiết</h1>
      {!response.success ? <WidgetErrorState message={response.error} /> : <>
      {response.data.series.length > 1 && <nav aria-label="Chuỗi dữ liệu" className="flex flex-wrap gap-2">{response.data.series.map((series) => <Link key={series.key} href={dashboardDetailHref(slug, widgetId, filters, { seriesKey: series.key })} className={`rounded-lg border px-3 py-1.5 text-sm ${series.key === (selection.seriesKey ?? response.data.series[0].key) ? "border-brand-500 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-500"}`}>{series.name}</Link>)}</nav>}
      <DataTableWidget key={JSON.stringify({ slug, widgetId, filters, selection, row })} widget={response.data.widget} result={response.data.result} slug={row ? undefined : slug} globalFilters={filters} detailSelection={row ? undefined : selection} />
      </>}
  </div>;
}
