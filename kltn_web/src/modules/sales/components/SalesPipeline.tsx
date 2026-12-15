"use client";

import { useDashboardQuery, useDashboardQueryCache } from "@/components/shell/DashboardQuerySession";
import { getSalesPipelineAction } from "../pipeline-actions";
import { SalesKanbanBoard } from "./SalesKanbanBoard";

async function loadSalesPipeline() {
  const result = await getSalesPipelineAction();
  if (!result.success) throw new Error(result.error);
  return result.data;
}

export function SalesPipeline() {
  const cache = useDashboardQueryCache();
  const { data, error, reload } = useDashboardQuery("sales", "pipeline", loadSalesPipeline, true);

  if (!data) {
    return (
      <div className="rounded-lg border border-zinc-200 bg-white p-6 text-sm">
        {error ? (
          <div role="alert" className="text-red-700">
            {error} <button type="button" className="ml-2 font-semibold underline" onClick={reload}>Thử lại</button>
          </div>
        ) : <p role="status" className="text-zinc-500">Đang tải cơ hội bán hàng…</p>}
      </div>
    );
  }

  const refreshAfterChange = () => {
    cache?.markStale("sales");
    return reload();
  };

  return (
    <div className="space-y-5">
      <SalesKanbanBoard {...data} onRefresh={reload} onChanged={refreshAfterChange} />
    </div>
  );
}
