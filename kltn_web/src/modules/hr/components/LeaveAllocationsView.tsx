"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CalendarPlus, LoaderCircle, Plus } from "lucide-react";
import { isoToVn } from "@/lib/date-vn";
import { allocationContextAction, allocationListAction } from "../leave-allocation-actions";
import { leaveActionData, leaveErrorMessage, WebLeaveError } from "../leave-web-client";
import { ALLOCATION_LABELS, AllocationStatus, allocationButton, type AllocationContext } from "./LeaveAllocationForm";
import { LeaveListFilters } from "./LeaveListFilters";

type List = Extract<Awaited<ReturnType<typeof allocationListAction>>, { success: true }>["data"];
export function LeaveAllocationsView() {
  const router = useRouter(), generation = useRef(0);
  const [search, setSearch] = useState(""), [query, setQuery] = useState("");
  const [status, setStatus] = useState<"ALL" | keyof typeof ALLOCATION_LABELS>("ALL"), [mine, setMine] = useState(false), [page, setPage] = useState(1), [refresh, setRefresh] = useState(0);
  const [departmentId, setDepartmentId] = useState("");
  const [snapshot, setSnapshot] = useState<{ key: string; data: List; context: AllocationContext } | null>(null);
  const [failure, setFailure] = useState<{ key: string; error: string } | null>(null);
  const key = JSON.stringify([query, status, departmentId, mine, page, refresh]);
  useEffect(() => { const timer = setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300); return () => clearTimeout(timer); }, [search]);
  useEffect(() => {
    const ticket = ++generation.current;
    Promise.all([allocationListAction({ q: query, status, departmentId: departmentId || undefined, mine, page }), allocationContextAction()]).then(([list, context]) => {
      if (generation.current !== ticket) return;
      setSnapshot({ key, data: leaveActionData(list), context: leaveActionData(context) }); setFailure(null);
    }).catch(cause => { if (generation.current === ticket) { setFailure({ key, error: leaveErrorMessage(cause) }); if (cause instanceof WebLeaveError && ["FORBIDDEN", "UNAUTHORIZED"].includes(cause.code)) setSnapshot(null); } });
    return () => { generation.current = ticket + 1; };
  }, [key, query, status, departmentId, mine, page]);
  const loading = snapshot?.key !== key && failure?.key !== key, data = snapshot?.key === key ? snapshot.data : null;
  const error = failure?.key === key ? failure.error : "";
  const canCreate = snapshot?.context.types.some(type => snapshot.context.manage || type.employeeRequests);
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="flex items-center gap-2 text-2xl font-bold"><CalendarPlus className="h-7 w-7 text-brand-500" />Cấp phép</h1>{canCreate && <Link href="/nghi-phep/cap-phep/new" className={`${allocationButton} bg-brand-500 text-white hover:bg-brand-600`}><Plus className="h-4 w-4" />{snapshot?.context.manage ? "Tạo mới" : "Đề nghị cấp phép"}</Link>}</div>
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <LeaveListFilters search={search} onSearchChange={setSearch} searchPlaceholder="Tìm nhân viên hoặc mô tả" status={status}
        statuses={[{ value: "ALL", label: "Tất cả trạng thái" }, ...Object.entries(ALLOCATION_LABELS).map(([value, label]) => ({ value, label }))]}
        onStatusChange={value => { setStatus(value as typeof status); setPage(1); }}
        department={snapshot?.context.manage ? { value: departmentId, options: snapshot.context.departments, onChange: value => { setDepartmentId(value); setPage(1); } } : undefined}
        onRefresh={() => setRefresh(value => value + 1)} loading={loading}>
        <label className="flex items-center gap-2 whitespace-nowrap text-sm"><input type="checkbox" checked={mine} onChange={event => { setMine(event.target.checked); setPage(1); }} className="accent-brand-500" />Cấp phép của tôi</label>
      </LeaveListFilters>
      <div className="overflow-x-auto" aria-busy={loading}>
      <table className="w-full min-w-[1080px] table-fixed text-left text-sm"><colgroup><col className="w-[19%]" /><col className="w-[15%]" /><col className="w-[25%]" /><col className="w-[8%]" /><col className="w-[11%]" /><col className="w-[12%]" /><col className="w-[10%]" /></colgroup>
        <thead className="border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900"><tr>{["Nhân viên", "Loại ngày nghỉ", "Mô tả", "Số ngày", "Từ ngày", "Đến ngày", "Trạng thái"].map(label => <th key={label} scope="col" className={`px-3 py-3 font-medium ${label === "Số ngày" ? "text-right" : ""}`}>{label}</th>)}</tr></thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {loading && <tr><td colSpan={7} className="p-8 text-center text-zinc-500"><LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" />Đang tải cấp phép…</td></tr>}
          {data?.items.map(row => { const href = `/nghi-phep/cap-phep/${encodeURIComponent(row.id)}`; return <tr key={row.id} onClick={event => { if (!(event.target as HTMLElement).closest("a, button") && !event.ctrlKey && !event.metaKey && !event.shiftKey) router.push(href); }} className="cursor-pointer hover:bg-brand-50/60 focus-within:bg-brand-50/60 dark:hover:bg-brand-950/30 dark:focus-within:bg-brand-950/30">
            <td className="px-3 py-2.5"><Link href={href} title={row.userName} aria-label={`Xem khoản cấp phép: ${row.name} — ${row.userName}`} className="block truncate font-medium focus-visible:outline-none focus-visible:underline">{row.userName}</Link></td>
            <td className="truncate px-3 py-2.5" title={row.leaveTypeLabel}>{row.leaveTypeLabel}</td><td className="truncate px-3 py-2.5" title={row.name}>{row.name}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{row.days.toLocaleString("vi-VN")}</td><td className="whitespace-nowrap px-3 py-2.5 text-xs tabular-nums">{isoToVn(row.startDate)}</td><td className="whitespace-nowrap px-3 py-2.5 text-xs tabular-nums">{row.endDate ? isoToVn(row.endDate) : "Không giới hạn"}</td><td className="px-3 py-2"><AllocationStatus status={row.status} /></td>
          </tr>; })}
          {!loading && !error && !data?.items.length && <tr><td colSpan={7} className="p-8 text-center text-zinc-500">Chưa có khoản cấp phép phù hợp.</td></tr>}
        </tbody>
      </table>
      </div>
    </div>
    {data && <div className="flex items-center justify-between gap-3 text-xs text-zinc-500"><p>{data.pagination.totalItems ? `${(page - 1) * 30 + 1}–${(page - 1) * 30 + data.items.length}` : "0"} / {data.pagination.totalItems} khoản cấp</p><div className="flex items-center gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage(value => value - 1)} className={`${allocationButton} border border-zinc-200 dark:border-zinc-700`}>Trước</button><span>{page}/{Math.max(1, data.pagination.totalPages)}</span><button type="button" disabled={page >= data.pagination.totalPages} onClick={() => setPage(value => value + 1)} className={`${allocationButton} border border-zinc-200 dark:border-zinc-700`}>Sau</button></div></div>}
  </div>;
}
