"use client";

import type { AiChart } from "../chart-schema";

export function AiChartCard({ chart }: { chart: AiChart }) {
  const maximum = Math.max(...chart.points.map((point) => Math.abs(point.value)), 1);
  const signed = chart.points.some((point) => point.value < 0);
  return (
    <figure className="mt-3 min-w-0 rounded-lg border border-zinc-200 bg-white p-3 dark:border-zinc-700 dark:bg-zinc-950">
      <figcaption className="mb-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">{chart.title}</figcaption>
      <ul className="max-h-80 space-y-2 overflow-y-auto" aria-label="Biểu đồ cột và giá trị dữ liệu">
        {chart.points.map((point, index) => (
          <li key={`${point.label}-${index}`} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-center gap-3 text-xs">
            <span className="break-words text-zinc-700 dark:text-zinc-300">{point.label}</span>
            <div className="min-w-0">
              <span className="tabular-nums text-zinc-900 dark:text-zinc-100">{new Intl.NumberFormat("vi-VN").format(point.value)}</span>
              <div className="relative mt-1 h-3 overflow-hidden rounded bg-zinc-100 dark:bg-zinc-800" aria-hidden="true">
                {signed && <span className="absolute left-1/2 h-full border-l border-zinc-400" />}
                <div className="absolute h-full rounded bg-brand-500" style={{
                  width: `${Math.abs(point.value) / maximum * (signed ? 50 : 100)}%`,
                  ...(signed ? point.value < 0 ? { right: "50%" } : { left: "50%" } : { left: 0 }),
                }} />
              </div>
            </div>
          </li>
        ))}
      </ul>
      {signed && <p className="mt-2 text-xs text-zinc-500">Mốc 0 ở giữa: số âm bên trái, số dương bên phải.</p>}
      <p className="mt-3 text-xs text-zinc-500">Nguồn: kết quả truy vấn theo quyền hiện tại. Không lưu dashboard.</p>
    </figure>
  );
}
