import { Download } from "lucide-react";
import type { LeaveRequestListItem } from "../leave-service";

export function LeaveEvidence({ request }: { request: LeaveRequestListItem }) {
  return <div className="mt-2 space-y-1.5">
    {request.period !== "FULL_DAY" ? <div className="text-xs font-semibold text-brand-600">{request.period === "MORNING" ? "Buổi sáng" : "Buổi chiều"} · 0,5 ngày</div> : null}
    {request.attachments.map(file => <a key={file.id} href={`/api/hr/leave/attachments/${encodeURIComponent(file.id)}`} download
      className="flex max-w-xs items-center gap-2 rounded-md border border-zinc-200 px-2 py-2 text-xs text-brand-600 hover:bg-brand-50 dark:border-zinc-700 dark:hover:bg-brand-950" title={file.originalName}>
      <Download className="h-4 w-4 shrink-0" /><span className="truncate">{file.originalName}</span>
    </a>)}
  </div>;
}
