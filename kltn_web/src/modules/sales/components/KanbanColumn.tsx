"use client";

import { useDroppable } from "@dnd-kit/core";
import { LeadCard, SerializedLead } from "./LeadCard";
import { LeadStatus } from "@prisma/client";

export type ColumnConfig = {
  id: LeadStatus;
  title: string;
  badgeColor: string;
  headerBorder: string;
};

export const KANBAN_COLUMNS: ColumnConfig[] = [
  {
    id: LeadStatus.NEW,
    title: "1. Tiếp nhận",
    badgeColor: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-300",
    headerBorder: "border-blue-500",
  },
  {
    id: LeadStatus.QUALIFYING,
    title: "2. Tư vấn & khảo sát",
    badgeColor: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300",
    headerBorder: "border-amber-500",
  },
  {
    id: LeadStatus.QUOTED,
    title: "3. Báo giá",
    badgeColor: "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-900 dark:bg-violet-950/30 dark:text-violet-300",
    headerBorder: "border-purple-500",
  },
  {
    id: LeadStatus.WAITING_SIGN,
    title: "4. Chờ phản hồi/ký",
    badgeColor: "border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
    headerBorder: "border-pink-500",
  },
  {
    id: LeadStatus.WON,
    title: "5. Đã chốt",
    badgeColor: "border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-900 dark:bg-brand-950/30 dark:text-brand-300",
    headerBorder: "border-brand-500",
  },
  {
    id: LeadStatus.LOST,
    title: "6. Thất bại",
    badgeColor: "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300",
    headerBorder: "border-rose-500",
  },
];

export function KanbanColumn({
  column,
  leads,
  onOpenDetails,
}: {
  column: ColumnConfig;
  leads: SerializedLead[];
  onOpenDetails: (lead: SerializedLead) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: column.id,
  });

  const totalValue = leads.reduce((sum, item) => sum + item.value, 0);
  const formattedTotal = new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    notation: "compact",
  }).format(totalValue);

  return (
    <div
      ref={setNodeRef}
      className={`flex flex-col rounded-lg border bg-zinc-50/70 dark:bg-zinc-900/30 p-4 transition-all min-w-[280px] w-80 shrink-0 ${
        isOver
          ? "border-brand-500 ring-2 ring-brand-500/20 bg-brand-50/20 dark:bg-brand-950/10"
          : "border-zinc-200 dark:border-zinc-800"
      }`}
    >
      {/* Column Header */}
      <div className={`pb-3 border-b-2 ${column.headerBorder} mb-4 flex items-center justify-between`}>
        <div>
          <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100 truncate max-w-[170px]">
            {column.title}
          </h3>
          <span className="text-[11px] font-semibold text-zinc-500 block mt-0.5">
            Tổng: {formattedTotal}
          </span>
        </div>

        <span
          className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md border px-2 text-xs font-semibold ${column.badgeColor}`}
        >
          {leads.length}
        </span>
      </div>

      {/* Cards Container */}
      <div className="flex-1 space-y-3 overflow-y-auto max-h-[calc(100vh-280px)] pr-1 scrollbar-thin">
        {leads.map((lead) => (
          <LeadCard key={lead.id} lead={lead} onOpenDetails={onOpenDetails} />
        ))}

        {leads.length === 0 && (
          <div className="rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800 p-6 text-center text-xs text-zinc-400">
            Kéo thả hoặc thêm cơ hội mới vào cột này
          </div>
        )}
      </div>
    </div>
  );
}
