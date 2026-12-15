"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FileCog, LoaderCircle, Plus } from "lucide-react";
import { getLeaveTypeSettingsAction } from "@/modules/timekeeping/configuration-actions";
import { LEAVE_APPROVAL_MODES, type LeaveTypeDefinition } from "../leave-type-defaults";
import { leaveActionData, leaveErrorMessage } from "../leave-web-client";

export function LeaveTypesView() {
  const router = useRouter();
  const [rows, setRows] = useState<LeaveTypeDefinition[] | null>(null), [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    getLeaveTypeSettingsAction(true).then(result => { if (active) setRows(leaveActionData(result)); })
      .catch(cause => { if (active) setError(leaveErrorMessage(cause)); });
    return () => { active = false; };
  }, []);
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="flex items-center gap-2 text-2xl font-bold"><FileCog className="h-7 w-7 text-brand-500" />Loại ngày nghỉ</h1>
      <Link href="/nghi-phep/cau-hinh/new" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"><Plus className="h-4 w-4" />Tạo mới</Link>
    </div>
    <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <table className="w-full min-w-[850px] text-left text-sm">
        <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900"><tr>{["Loại ngày nghỉ", "Dùng quỹ phép", "Ngày công", "Phê duyệt", "Trạng thái"].map(label => <th key={label} scope="col" className="px-5 py-3 font-semibold">{label}</th>)}</tr></thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {!rows && !error && <tr><td colSpan={5} className="p-8 text-center text-zinc-500"><LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" />Đang tải danh mục…</td></tr>}
          {error && <tr><td colSpan={5} role="alert" className="p-8 text-center text-red-600">{error}</td></tr>}
          {rows?.map(row => { const href = `/nghi-phep/cau-hinh/${encodeURIComponent(row.code)}`; return <tr key={row.code}
            onClick={event => { if (!(event.target as HTMLElement).closest("a, button") && !event.ctrlKey && !event.metaKey && !event.shiftKey) router.push(href); }}
            className="cursor-pointer hover:bg-brand-50/60 focus-within:bg-brand-50/60 dark:hover:bg-brand-950/30 dark:focus-within:bg-brand-950/30">
            <td className="max-w-sm px-5 py-3"><Link href={href} className="block truncate font-semibold focus-visible:outline-none focus-visible:underline">{row.label}</Link><p className="mt-0.5 font-mono text-xs text-zinc-500">{row.code}</p>{row.description && <p title={row.description} className="mt-1 truncate text-xs text-zinc-500">{row.description}</p>}</td>
            <td className="px-5 py-3">{row.deductAnnualLeave ? "Có" : "Không"}</td><td className="whitespace-nowrap px-5 py-3 font-semibold">{row.workCredit.toLocaleString("vi-VN")} công</td>
            <td className="px-5 py-3">{LEAVE_APPROVAL_MODES[row.approvalMode]}{row.timeOffOfficerName && <p className="mt-1 text-xs text-zinc-500">{row.timeOffOfficerName}</p>}</td><td className="px-5 py-3"><span className={`inline-flex whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium ${row.isActive ? "bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300" : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"}`}>{row.isActive ? "Đang dùng" : "Tạm ngừng"}</span></td>
          </tr>; })}
          {rows?.length === 0 && <tr><td colSpan={5} className="p-8 text-center text-zinc-500">Chưa có loại ngày nghỉ.</td></tr>}
        </tbody>
      </table>
    </div>
  </div>;
}
