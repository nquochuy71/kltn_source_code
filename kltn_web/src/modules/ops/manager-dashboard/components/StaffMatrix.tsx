"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import type { ManagerDashboard } from "../service";
import { SOURCE_LABELS, STATUS_LABELS } from "../kpi-calculator";
import { Disclosure, Facts, hours, number, rate, ReportTable, time } from "./report-ui";

type Staff = ManagerDashboard["staffRows"][number];
const detailFilters = { all: "Tất cả", overdue: "Quá hạn", rework: "Bị trả lại", stuck: "Vướng mắc" };

function StaffBreakdown({ person, attendance, supervisor }: { person: Staff; attendance: boolean; supervisor: boolean }) {
  const deadlines = supervisor ? person.deadlines : person.workerDeadlines;
  return <Disclosure title={supervisor ? "Chi tiết chỉ số" : "Chi tiết chỉ số và cách tính điểm"}>
    <div className="grid gap-5 sm:grid-cols-2">
      <Facts title="Khối lượng và tiến độ" entries={[
        { label: "Theo quy trình", value: person.sources.sop || null },
        { label: "Giao tay", value: person.sources.adhoc || null },
        ...Object.entries(STATUS_LABELS).map(([key, label]) => ({ label, value: person.buckets[key as keyof Staff["buckets"]] || null })),
        { label: "Tỷ lệ hoàn thành", value: person.completion === null ? null : rate(person.completion) },
        { label: "Hoàn thành theo định mức", value: person.weighted === null ? null : rate(person.weighted) },
      ]} />
      <Facts title="Đúng hạn và chứng từ" entries={[
        { label: supervisor ? "Đúng hạn vận hành" : "Đúng hạn cá nhân", value: person.total ? rate(supervisor ? person.otd : person.workerOtd) : null },
        { label: "Xong sớm", value: deadlines.early || null },
        { label: "Xong đúng hạn", value: deadlines.onTime || null },
        { label: "Xong trễ", value: deadlines.late || null },
        { label: supervisor ? "Việc đang quá hạn" : "Việc quá hạn theo SLA cá nhân", value: deadlines.overdue || null },
        { label: "Giờ trễ của việc đang mở", value: person.activeOverdue > 0 ? hours(person.activeOverdue) : null },
        { label: "Giờ trễ của việc đã xong", value: person.completedLate > 0 ? hours(person.completedLate) : null },
        { label: "Chờ chứng từ", value: person.waitHours > 0 ? hours(person.waitHours) : null },
        { label: "Chờ chứng từ trong lúc quá hạn", value: person.waitDuringLate > 0 ? hours(person.waitDuringLate) : null },
      ]} />
      <Facts title="Giờ và khối lượng còn lại" entries={[
        { label: "Định mức đã hoàn thành", value: person.benchmark > 0 ? hours(person.earned) : null },
        { label: "Giờ ghi trên công việc", value: person.recorded > 0 ? hours(person.recorded) : null },
        { label: "Giờ đang tính tạm", value: person.running > 0 ? hours(person.running) : null },
        { label: "Việc có ghi thời gian", value: person.timer || null },
        { label: "Việc bị giới hạn giờ", value: person.capped || null },
        { label: "Việc thiếu dữ liệu tính giờ", value: person.missingTimer || null },
        { label: "Giờ chấm công", value: attendance && person.attendance !== null ? hours(person.attendance) : null },
        { label: "Hiệu suất quỹ giờ", value: attendance && person.utilization !== null ? rate(person.utilization) : null },
        { label: "Định mức còn lại", value: !supervisor && person.remaining > 0 ? hours(person.remaining) : null },
        { label: "Giờ làm việc còn lại", value: !supervisor && person.remainingCapacity !== null ? hours(person.remainingCapacity) : null },
        { label: "Khách hàng có việc mở", value: !supervisor ? person.activeCustomers || null : null },
        { label: "Việc mở thiếu định mức", value: !supervisor ? person.unestimatedOpen || null : null },
      ]} />
      <Facts title="Kiểm duyệt" entries={[
        { label: "Đạt ngay lần duyệt đầu", value: person.fpy === null ? "Chưa có quyết định" : rate(person.fpy) },
        { label: "Việc đã có quyết định", value: person.qcDecided || null },
        { label: "Lượt trả lại", value: person.rework || null },
      ]} />
    </div>
    {!supervisor && <p className="mt-4 border-t border-zinc-100 pt-3 text-sm text-zinc-600">
      Điểm KPI gồm 40% tiến độ, 35% đúng hạn cá nhân và 25% tỷ lệ đạt ngay lần duyệt đầu. Khi thiếu dữ liệu, các phần có dữ liệu được quy đổi về 100%.
    </p>}
  </Disclosure>;
}

export function StaffMatrix({ rows, attendance, supervisor }: { rows: Staff[]; attendance: boolean; supervisor: boolean }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [detailFilter, setDetailFilter] = useState<keyof typeof detailFilters>("all");
  const person = rows.find(row => row.id === selected);
  const details = person?.details.filter(task => detailFilter === "all" ||
    (detailFilter === "overdue" && task.overdue) || (detailFilter === "rework" && task.reverts > 0) ||
    (detailFilter === "stuck" && task.status === "stuck")) ?? [];

  if (!rows.length) return <p className="rounded-lg bg-zinc-50 p-3 text-sm text-zinc-600">Chưa có nhân sự phát sinh công việc trong bộ lọc.</p>;

  return <>
    <ReportTable headers={[
      "Nhân sự", "Đã xong / Tổng", "Đang quá hạn", ...(!supervisor ? ["Mức tải", "KPI /100"] : []),
    ]}>
      {rows.map(row => (
        <tr key={row.id} className="hover:bg-zinc-50">
          <td>
            <button type="button" aria-haspopup="dialog" onClick={() => { setSelected(row.id); setDetailFilter("all"); }}
              className="font-semibold text-brand-700 underline decoration-brand-200 underline-offset-2 hover:decoration-brand-700">{row.name}</button>
            {row.department && <p className="mt-0.5 text-xs text-zinc-600">{row.department}</p>}
            {!row.active && <p className="mt-0.5 text-xs text-amber-700">Đã ngừng hoạt động</p>}
          </td>
          <td>{row.total ? `${number(row.buckets.done)} / ${number(row.total)}` : "Chưa có việc"}</td>
          <td>{row.deadlines.overdue > 0 ? <span className="rounded-full bg-red-50 px-2 py-0.5 font-semibold text-red-700">{number(row.deadlines.overdue)}</span> : <span className="text-zinc-500">—</span>}</td>
          {!supervisor && <>
            <td className={row.workload === "Quá tải" ? "font-semibold text-amber-700" : "text-zinc-600"}>{row.workload ?? "—"}</td>
            <td className="font-semibold text-brand-700">{number(row.score)}</td>
          </>}
        </tr>
      ))}
    </ReportTable>
    <Sheet open={Boolean(person)} onOpenChange={open => { if (!open) setSelected(null); }}>
      <SheetContent className="overflow-y-auto p-5 sm:p-6" aria-describedby="staff-dashboard-detail">
        {person && <>
          <SheetTitle>{person.name}</SheetTitle>
          <p id="staff-dashboard-detail" className="mt-1 text-sm text-zinc-600">{[person.code, person.department, person.role, `${person.total} đầu việc`].filter(Boolean).join(" · ")}</p>
          <div className="mt-4" key={person.id}><StaffBreakdown person={person} attendance={attendance} supervisor={supervisor} /></div>
          <div className="my-4 flex flex-wrap gap-2">
            {(Object.entries(detailFilters) as [keyof typeof detailFilters, string][]).map(([key, label]) =>
              <button key={key} type="button" aria-pressed={detailFilter === key} onClick={() => setDetailFilter(key)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${detailFilter === key ? "border-brand-200 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-600"}`}>
                {label}
              </button>)}
          </div>
          {!details.length && <p className="text-sm text-zinc-600">Chưa có công việc trong nhóm này.</p>}
          <ul className="divide-y divide-zinc-100">
            {details.map(task => <li key={task.id} className="py-3">
              <Link href={`/tasks/${task.id}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline">
                {task.title}<ArrowUpRight aria-hidden className="size-3.5 shrink-0" />
              </Link>
              <p className="mt-0.5 text-xs text-zinc-600">{[SOURCE_LABELS[task.source], task.customer, STATUS_LABELS[task.status], task.due ? time(task.due) : null].filter(Boolean).join(" · ")}</p>
            </li>)}
          </ul>
        </>}
      </SheetContent>
    </Sheet>
  </>;
}
