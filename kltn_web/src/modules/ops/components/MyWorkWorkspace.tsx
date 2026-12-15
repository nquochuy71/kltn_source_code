"use client";

import { useCallback } from "react";
import { useDashboardQuery, useDashboardQueryCache } from "@/components/shell/DashboardQuerySession";
import { WorkPriorityAssistant } from "@/modules/ai/components/WorkPriorityAssistant";
import { CreateAdHocTaskModal } from "@/modules/tasks/CreateAdHocTaskModal";
import { getMyWorkWorkspaceAction } from "../my-work-actions";
import { WorkBoard } from "./WorkBoard";
import { WorkTabs } from "./WorkTabs";

export function MyWorkWorkspace({ period, category }: { period?: string; category?: string }) {
  const cache = useDashboardQueryCache();
  const loadWorkspace = useCallback(async () => {
    const result = await getMyWorkWorkspaceAction({ period, category });
    if (!result.success) throw new Error(result.error);
    return result.data;
  }, [period, category]);
  const { data, error, reload } = useDashboardQuery("work", JSON.stringify([period, category]), loadWorkspace, true);

  if (!data) {
    return (
      <div className="rounded-lg border border-zinc-200 bg-white p-6 text-sm">
        {error ? (
          <div role="alert" className="text-red-700">
            {error} <button type="button" className="ml-2 font-semibold underline" onClick={reload}>Thử lại</button>
          </div>
        ) : <p role="status" className="text-zinc-500">Đang tải công việc…</p>}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-6 rounded-lg border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {data.createOptions.canCreate && <CreateAdHocTaskModal
            customers={data.createOptions.customers}
            staff={data.createOptions.staff}
            currentUserId={data.userId}
            defaultSelf
            buttonLabel="Tạo việc"
          />}
        </div>
        <WorkTabs
          categories={data.categories}
          period={period}
          selectedCategoryId={category ?? "ALL"}
          stats={data.stats}
        />
        <WorkPriorityAssistant period={period} categoryId={category} tasks={data.tasks} />
        <WorkBoard
          tasks={data.tasks}
          collapsePhasesByDefault
          onChanged={() => cache?.markStale("work", "calendar")}
        />
      </div>
    </div>
  );
}
