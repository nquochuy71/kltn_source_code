"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import {
  ArrowRight,
  Bot,
  Info,
  LoaderCircle,
  RefreshCw,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import type { TaskStatus } from "@prisma/client";
import { useDashboardQuery } from "@/components/shell/DashboardQuerySession";
import { TASK_STATUS_LABEL } from "@/lib/format";
import type { AiProviderName } from "../provider-catalog";
import type { WorkPriorityAnalysisResult, WorkPriorityRow } from "../work-priority-analysis";
import { AiProviderSelector, useAiProviderSelection } from "./AiProviderSelector";

type StreamEvent =
  | { type: "model"; provider: string; model: string; fallbackFromModel: string | null }
  | { type: "result"; data: WorkPriorityAnalysisResult }
  | { type: "empty" }
  | { type: "error"; message: string };

const ANALYSIS_ERROR = "AI đang gặp sự cố";

async function requestAnalysis(
  filters: { period?: string; categoryId?: string; provider?: AiProviderName },
  onModel: (model: string) => void,
): Promise<WorkPriorityAnalysisResult | null> {
  const response = await fetch("/api/ai/work-priorities", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(filters),
  }).catch(() => { throw new Error(ANALYSIS_ERROR); });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { message?: string } | null;
    throw new Error(payload?.message ?? ANALYSIS_ERROR);
  }
  if (!response.body) throw new Error(ANALYSIS_ERROR);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: WorkPriorityAnalysisResult | null | undefined;

  function consume(line: string) {
    if (!line.trim()) return;
    const event = JSON.parse(line) as StreamEvent;
    if (event.type === "model") onModel(event.model);
    else if (event.type === "result") result = event.data;
    else if (event.type === "empty") result = null;
    else if (event.type === "error") throw new Error(event.message || ANALYSIS_ERROR);
  }

  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) consume(line);
      if (done) break;
    }
    consume(buffer);
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError) throw new Error(ANALYSIS_ERROR);
    throw error;
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }

  if (result === undefined) throw new Error(ANALYSIS_ERROR);
  return result;
}

const statusClass: Record<TaskStatus, string> = {
  TODO: "text-zinc-700 dark:text-zinc-300",
  IN_PROGRESS: "text-blue-700 dark:text-blue-300",
  WAITING_DOCS: "text-amber-700 dark:text-amber-300",
  REVIEW: "text-violet-700 dark:text-violet-300",
  STUCK: "text-red-700 dark:text-red-300",
  DONE: "text-emerald-700 dark:text-emerald-300",
  SUBMITTED: "text-brand-700 dark:text-brand-300",
  DELIVERED: "text-brand-700 dark:text-brand-300",
};

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(value));
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(value));
}

function WorkLink({ taskId }: { taskId: string }) {
  return (
    <Link
      href={`/tasks/${taskId}`}
      className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300"
    >
      Xem việc <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
    </Link>
  );
}

function TaskIdentity({ row }: { row: WorkPriorityRow }) {
  return (
    <div className="min-w-0">
      <p className="font-semibold text-zinc-950 dark:text-zinc-50">{row.title}</p>
      <p className="mt-1 truncate text-xs text-zinc-500 dark:text-zinc-400">
        {row.customerName ?? "Không gắn khách hàng"}
        {row.benchmarkHours !== null ? ` · Chuẩn ${row.benchmarkHours} giờ` : ""}
      </p>
    </div>
  );
}

function PriorityTable({ rows }: { rows: WorkPriorityRow[] }) {
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[920px] text-left text-sm">
          <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
            <tr>
              <th className="w-20 px-4 py-3 text-center font-semibold">Ưu tiên</th>
              <th className="px-4 py-3 font-semibold">Công việc</th>
              <th className="w-44 px-4 py-3 font-semibold">Trạng thái / Hạn</th>
              <th className="px-4 py-3 font-semibold">AI nhận định</th>
              <th className="w-28 px-4 py-3 text-right font-semibold">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {rows.map((row) => (
              <tr key={row.taskId} className="align-top hover:bg-zinc-100/70 dark:hover:bg-zinc-800/60">
                <td className="px-4 py-4 text-center">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-zinc-900 text-xs font-bold text-white dark:bg-zinc-100 dark:text-zinc-900">
                    {row.rank}
                  </span>
                </td>
                <td className="max-w-[280px] px-4 py-4"><TaskIdentity row={row} /></td>
                <td className="px-4 py-4 text-xs">
                  <p className={`font-semibold ${statusClass[row.status]}`}>{TASK_STATUS_LABEL[row.status]}</p>
                  <p className="mt-1 text-zinc-600 dark:text-zinc-300">{row.dueLabel}</p>
                  {row.dueAt && <p className="mt-0.5 text-zinc-400">{formatDate(row.dueAt)}</p>}
                </td>
                <td className="max-w-[430px] px-4 py-4 text-xs leading-5 text-zinc-700 dark:text-zinc-300">{row.aiReason}</td>
                <td className="px-4 py-4 text-right"><WorkLink taskId={row.taskId} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ol className="divide-y divide-zinc-200 md:hidden dark:divide-zinc-800">
        {rows.map((row) => (
          <li key={row.taskId} className="space-y-3 p-4">
            <div className="flex items-start gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-xs font-bold text-white dark:bg-zinc-100 dark:text-zinc-900">
                {row.rank}
              </span>
              <TaskIdentity row={row} />
            </div>
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className={`font-semibold ${statusClass[row.status]}`}>{TASK_STATUS_LABEL[row.status]}</span>
              <span className="text-zinc-600 dark:text-zinc-300">{row.dueLabel}</span>
            </div>
            <p className="text-xs leading-5 text-zinc-700 dark:text-zinc-300">{row.aiReason}</p>
            <div className="text-right"><WorkLink taskId={row.taskId} /></div>
          </li>
        ))}
      </ol>
    </>
  );
}

export function WorkPriorityAssistant({
  period,
  categoryId,
  tasks,
}: {
  period?: string;
  categoryId?: string;
  tasks: readonly { id: string; status: string }[];
}) {
  const { providers, selectedProvider, selectProvider, isLoadingProviders } = useAiProviderSelection("work-priority");
  const provider = (providers.find((item) => item.provider === selectedProvider) ?? providers[0])?.provider;
  const query = JSON.stringify([period, categoryId, provider ?? selectedProvider]);
  const [progress, setProgress] = useState<{ query: string; model: string } | null>(null);
  const loadAnalysis = useCallback(
    () => requestAnalysis({ period, categoryId, provider }, model => setProgress({ query, model })),
    [period, categoryId, provider, query],
  );
  const { data: result, error, pending, reload } = useDashboardQuery("work-priority", query, loadAnalysis, "manual");
  const activeModel = progress?.query === query ? progress.model : null;
  const canAnalyze = !isLoadingProviders && Boolean(provider) && !pending;
  const taskStatuses = new Map(tasks.map(task => [task.id, task.status]));
  const rows = result?.rows.filter(row => taskStatuses.get(row.taskId) === row.status) ?? [];

  const analyze = () => {
    if (!canAnalyze) return;
    setProgress(null);
    void reload();
  };

  const metadata = result
    ? [
        `Nhà cung cấp: ${result.provider}`,
        `Model: ${result.model}`,
        ...(result.fallbackFromModel ? [`Model chính gặp lỗi: ${result.fallbackFromModel}`] : []),
      ].join("\n")
    : "";

  return (
    <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900" aria-label="AI tóm tắt">
      <div className="flex flex-col gap-3 border-b border-zinc-200 px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between dark:border-zinc-800">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white">
            <Bot className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">Việc nên làm tiếp theo</h2>
            {result && (
              <span className="inline-flex cursor-help items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400" title={metadata}>
                Phân tích bởi AI lúc {formatDateTime(result.analyzedAt)}
                <Info className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AiProviderSelector
            providers={providers}
            selectedProvider={provider ?? null}
            onSelect={selectProvider}
            loading={isLoadingProviders}
            disabled={pending}
            compact
          />
          <button
            type="button"
            onClick={analyze}
            disabled={!canAnalyze}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-brand-600 px-3.5 text-xs font-semibold text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {pending ? (
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : result !== undefined ? (
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            )}
            {pending ? "Đang phân tích" : result !== undefined ? "Cập nhật gợi ý" : "AI gợi ý việc tiếp theo"}
          </button>
        </div>
      </div>

      {!pending && !error && result === undefined && (
        <div className="px-4 py-5 text-sm text-zinc-500 dark:text-zinc-400">
          {isLoadingProviders
            ? "Đang tải danh sách model AI…"
            : provider
              ? "Chọn model và bấm AI gợi ý việc tiếp theo để phân tích các công việc đang xem."
              : "Không có model AI khả dụng."}
        </div>
      )}
      {pending && (
        <div className="flex items-center gap-2 px-4 py-6 text-sm text-zinc-700 dark:text-zinc-300" role="status">
          <LoaderCircle className="h-5 w-5 animate-spin text-brand-600" aria-hidden="true" />
          {activeModel ? `AI ${activeModel} đang xử lý` : "AI đang xử lý"}
        </div>
      )}
      {!pending && result !== undefined && rows.length === 0 && (
        <div className="px-4 py-6 text-sm font-medium text-zinc-600 dark:text-zinc-300">
          {result?.rows.length ? "Danh sách công việc đã thay đổi. Bấm Cập nhật gợi ý để phân tích lại." : "Không có dữ liệu"}
        </div>
      )}
      {error && (
        <div className="flex flex-col gap-3 px-4 py-6 sm:flex-row sm:items-center sm:justify-between" role="alert">
          <div className="flex items-center gap-2 text-sm font-semibold text-red-600 dark:text-red-400">
            <TriangleAlert className="h-5 w-5" aria-hidden="true" />
            {error}
          </div>
          <button type="button" onClick={analyze} disabled={!canAnalyze} className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-brand-700 hover:underline disabled:opacity-60 dark:text-brand-300">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Thử lại
          </button>
        </div>
      )}
      {rows.length > 0 && <PriorityTable rows={rows} />}
    </section>
  );
}
