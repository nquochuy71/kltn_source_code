"use client";

import { LoaderCircle, Search } from "lucide-react";
import { homNayIso, isoToVn } from "@/lib/date-vn";
import { formatWorkDays } from "@/lib/format";
import type { DailyAttendanceStatus } from "@/modules/timekeeping/daily-attendance";
import type { MonthlyTimesheetDay, MonthlyTimesheetRow } from "@/modules/timekeeping/timesheet-actions";
import { UserProfilePopover } from "@/components/ui/UserProfilePopover";

const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;

const STATUS_LABELS: Record<DailyAttendanceStatus, string> = {
  ON_TIME: "Đúng giờ",
  LATE: "Đi muộn",
  NEEDS_REVIEW: "Cần kiểm tra",
  REJECTED: "Không công nhận",
  WFH_APPROVED: "WFH đã duyệt",
  PAID_LEAVE: "Phép năm",
  OTHER_LEAVE: "Nghỉ khác",
  DAY_OFF: "Ngày nghỉ",
  ABSENT: "Vắng mặt",
  NOT_CHECKED_IN: "Chưa check-in",
  NOT_DUE: "Chưa đến ngày",
};

function weekdayOf(date: string) {
  return WEEKDAYS[new Date(`${date}T00:00:00.000Z`).getUTCDay()];
}

function dayNumber(date: string) {
  return Number(date.slice(-2));
}

function formatTime(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function cellTone(day: MonthlyTimesheetDay) {
  if ((day.status === "ON_TIME" || day.status === "LATE") && (!day.checkOutTime || day.isEarlyLeave)) {
    return "bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/35 dark:text-amber-300";
  }
  const tones: Record<DailyAttendanceStatus, string> = {
    ON_TIME: "bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/35 dark:text-emerald-300",
    LATE: "bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/35 dark:text-amber-300",
    NEEDS_REVIEW: "bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/35 dark:text-red-300",
    REJECTED: "bg-rose-100 text-rose-800 hover:bg-rose-200 dark:bg-rose-950/45 dark:text-rose-300",
    WFH_APPROVED: "bg-violet-50 text-violet-700 hover:bg-violet-100 dark:bg-violet-950/35 dark:text-violet-300",
    PAID_LEAVE: "bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-950/35 dark:text-blue-300",
    OTHER_LEAVE: "bg-orange-50 text-orange-700 hover:bg-orange-100 dark:bg-orange-950/35 dark:text-orange-300",
    DAY_OFF: "bg-zinc-100 text-zinc-500 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-400",
    ABSENT: "bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/35 dark:text-rose-300",
    NOT_CHECKED_IN: "bg-white text-zinc-300 hover:bg-zinc-50 dark:bg-zinc-950 dark:text-zinc-700",
    NOT_DUE: "bg-white text-zinc-300 hover:bg-zinc-50 dark:bg-zinc-950 dark:text-zinc-700",
  };
  return tones[day.status];
}

function cellTitle(day: MonthlyTimesheetDay) {
  const details = [
    isoToVn(day.date),
    STATUS_LABELS[day.status],
    day.statusDetail,
    day.checkInTime ? `Check-in: ${formatTime(day.checkInTime)}` : null,
    day.checkOutTime ? `Check-out: ${formatTime(day.checkOutTime)}` : null,
    day.totalHours ? `Tổng giờ: ${day.totalHours.toLocaleString("vi-VN")}` : null,
    `Công ghi nhận: ${formatWorkDays(day.creditedDays)}`,
  ];
  return details.filter(Boolean).join(" · ");
}

function statusLabel(day: MonthlyTimesheetDay) {
  if (day.status === "DAY_OFF" && day.dayOffKind === null) return day.statusDetail ?? STATUS_LABELS.DAY_OFF;
  if (day.status === "DAY_OFF" && day.dayOffKind === "HOLIDAY") return day.statusDetail ?? "Ngày lễ";
  if (day.status === "DAY_OFF" && day.dayOffKind === "COMPANY_OFF") return day.statusDetail ?? "Nghỉ công ty";
  if (day.status === "PAID_LEAVE" || day.status === "OTHER_LEAVE") return day.statusDetail ?? STATUS_LABELS[day.status];
  if (day.status === "ON_TIME" || day.status === "LATE") {
    if (!day.checkOutTime) return "Thiếu giờ ra";
    if (day.isEarlyLeave) return day.status === "LATE" ? "Đi muộn · Về sớm" : "Về sớm";
  }
  return STATUS_LABELS[day.status];
}

function PersonalAttendanceTable({ days }: { days: MonthlyTimesheetDay[] }) {
  const today = homNayIso();
  return (
    <div className="max-h-[640px] overflow-auto">
      <table className="w-full min-w-[600px] text-left text-sm tabular-nums">
        <caption className="sr-only">Chi tiết chấm công cá nhân theo từng ngày trong tháng</caption>
        <thead className="sticky top-0 z-10 bg-zinc-50 text-xs text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">Ngày</th>
            <th scope="col" className="px-4 py-3 text-center font-medium">Giờ vào</th>
            <th scope="col" className="px-4 py-3 text-center font-medium">Giờ ra</th>
            <th scope="col" className="px-4 py-3 text-right font-medium">Công</th>
            <th scope="col" className="w-1/3 px-4 py-3 font-medium">Trạng thái</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {days.map((day) => (
            <tr key={day.date} className={day.date === today ? "bg-brand-50/60 dark:bg-brand-950/20" : "hover:bg-zinc-50 dark:hover:bg-zinc-900/40"}>
              <th scope="row" className="whitespace-nowrap px-4 py-3 font-medium text-zinc-900 dark:text-zinc-100">
                {isoToVn(day.date)} <span className="ml-2 text-xs font-normal text-zinc-500">{weekdayOf(day.date)}</span>
              </th>
              <td className="whitespace-nowrap px-4 py-3 text-center text-zinc-700 dark:text-zinc-300">{formatTime(day.checkInTime)}</td>
              <td className="whitespace-nowrap px-4 py-3 text-center text-zinc-700 dark:text-zinc-300">{formatTime(day.checkOutTime)}</td>
              <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-zinc-900 dark:text-zinc-100">
                {day.status === "NOT_DUE" || (day.status === "DAY_OFF" && day.creditedDays === 0) ? "—" : formatWorkDays(day.creditedDays)}
              </td>
              <td className="px-4 py-3">
                <span title={cellTitle(day)} className={`inline-block rounded-md px-2 py-1 text-xs font-medium ${cellTone(day)}`}>
                  {statusLabel(day)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const NON_ADJUSTABLE_STATUSES: DailyAttendanceStatus[] = [
  "DAY_OFF",
  "PAID_LEAVE",
  "OTHER_LEAVE",
  "NOT_DUE",
];

function AttendanceCell({
  day,
  employeeName,
  onAdjust,
  isLoading,
}: {
  day: MonthlyTimesheetDay;
  employeeName: string;
  onAdjust?: () => void;
  isLoading: boolean;
}) {
  const hasCredit = day.status === "ON_TIME" || day.status === "LATE" || day.status === "NEEDS_REVIEW"
    || day.status === "WFH_APPROVED" || day.status === "PAID_LEAVE" || day.creditedDays > 0;
  const canAdjust = Boolean(onAdjust) && !NON_ADJUSTABLE_STATUSES.includes(day.status);
  const content = isLoading ? (
    <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
  ) : hasCredit ? <span className="font-semibold">{formatWorkDays(day.creditedDays)}</span>
      : day.status === "OTHER_LEAVE" ? <span className="font-semibold">Nghỉ</span>
        : day.status === "REJECTED" ? <span className="font-semibold">Từ chối</span>
          : day.status === "DAY_OFF" ? day.dayOffKind === "HOLIDAY"
            ? <span className="font-semibold">Lễ</span>
            : day.dayOffKind === "COMPANY_OFF"
              ? <span className="font-semibold">Nghỉ</span>
              : null
            : day.status === "ABSENT" ? <span className="font-semibold">Vắng</span>
              : <span>—</span>;
  const contentClassName = `flex h-11 w-full items-center justify-center whitespace-nowrap px-2 text-xs tabular-nums transition-colors ${cellTone(day)}`;

  return (
    <td className="min-w-14 border-b border-r border-zinc-200 p-0 text-center align-middle dark:border-zinc-800">
      {canAdjust ? (
        <button
          type="button"
          onClick={onAdjust}
          disabled={isLoading}
          title={`${cellTitle(day)} · Nhấn để đối chiếu hoặc điều chỉnh`}
          aria-label={`Đối chiếu chấm công ngày ${isoToVn(day.date)} của ${employeeName}`}
          className={`${contentClassName} cursor-pointer focus-visible:relative focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 disabled:cursor-wait`}
        >
          {content}
        </button>
      ) : (
        <div title={cellTitle(day)} className={`${contentClassName} cursor-help`}>
          {content}
        </div>
      )}
    </td>
  );
}

export type MonthlyAttendanceFilters = { query: string; department: string; onlyMissing: boolean };

export function MonthlyAttendanceMatrix({
  rows,
  filters,
  onAdjustDay,
  adjustmentLoadingKey = null,
  variant = "management",
}: {
  rows: MonthlyTimesheetRow[];
  filters?: { value: MonthlyAttendanceFilters; departments: string[]; onChange: (filters: MonthlyAttendanceFilters) => void };
  onAdjustDay?: (userId: string, date: string) => void;
  adjustmentLoadingKey?: string | null;
  variant?: "management" | "personal";
}) {
  const dates = rows[0]?.days.map((day) => day.date) ?? [];
  const isPersonal = variant === "personal";

  return (
    <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div className="space-y-3 border-b border-zinc-200 p-4 dark:border-zinc-800">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <p className="mt-0.5 text-xs text-zinc-500">{isPersonal ? "Giờ vào, giờ ra và công ghi nhận theo từng ngày trong tháng." : "Rê chuột để xem giờ vào/ra hoặc bấm để đối chiếu, điều chỉnh."}</p>
          </div>
          {!isPersonal && filters && <div className="grid gap-2 sm:grid-cols-[minmax(240px,1fr)_220px_auto]">
            <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" /><input value={filters.value.query} onChange={(event) => filters.onChange({ ...filters.value, query: event.target.value })} placeholder="Tìm nhân viên..." className="h-9 w-full rounded-lg border border-zinc-200 bg-white pl-9 pr-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/30 dark:border-zinc-800 dark:bg-zinc-950" /></div>
            <select aria-label="Lọc phòng ban trong ma trận" value={filters.value.department} onChange={(event) => filters.onChange({ ...filters.value, department: event.target.value })} className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm focus:ring-2 focus:ring-brand-500 dark:border-zinc-800 dark:bg-zinc-950"><option value="ALL">Tất cả phòng ban</option>{filters.departments.map((item) => <option key={item} value={item}>{item}</option>)}</select>
            <label className="flex h-9 items-center gap-2 rounded-lg border border-zinc-200 px-3 text-sm text-zinc-700 dark:border-zinc-800 dark:text-zinc-300"><input type="checkbox" checked={filters.value.onlyMissing} onChange={(event) => filters.onChange({ ...filters.value, onlyMissing: event.target.checked })} className="h-4 w-4 rounded border-zinc-300 text-brand-500 focus:ring-brand-500" />Chỉ hiện thiếu công</label>
          </div>}
        </div>
        {!isPersonal && <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-zinc-600 dark:text-zinc-300">
          <Legend className="bg-emerald-100" label="Đúng giờ" /><Legend className="bg-amber-100" label="Muộn/thiếu giờ ra/về sớm" /><Legend className="bg-red-100" label="Cần kiểm tra" /><Legend className="bg-rose-100" label="Vắng/không công nhận" /><Legend className="bg-blue-100" label="Nghỉ hưởng công" /><Legend className="bg-violet-100" label="WFH đã duyệt" /><Legend className="bg-orange-100" label="Nghỉ khác" /><Legend className="bg-zinc-200" label="Nghỉ/Lễ; nghỉ tuần để trống" />
        </div>}
      </div>

      {rows.length === 0 ? (
        <div className="p-12 text-center text-sm text-zinc-500">Không có nhân viên phù hợp với bộ lọc ma trận.</div>
      ) : isPersonal ? (
        <PersonalAttendanceTable days={rows[0].days} />
      ) : (
        <div className="max-h-[640px] overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-left text-sm tabular-nums">
            <thead>
              <tr>
                <th className="sticky left-0 top-0 z-40 min-w-[200px] border-b border-r border-zinc-200 bg-zinc-50 px-3 py-1.5 text-[10px] uppercase text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">Nhân viên</th>
                {dates.map((date) => <th key={date} scope="col" className={`sticky top-0 z-30 min-w-14 border-b border-r border-zinc-200 bg-zinc-50 px-2 py-2 text-center dark:border-zinc-800 dark:bg-zinc-900 ${weekdayOf(date) === "T7" || weekdayOf(date) === "CN" ? "text-red-500" : "text-zinc-600 dark:text-zinc-300"}`}><span className="block text-xs font-semibold">{dayNumber(date)}</span><span className="block text-[10px] font-normal">{weekdayOf(date)}</span></th>)}
                <th className="sticky top-0 z-30 min-w-[58px] border-b border-r border-zinc-200 bg-zinc-50 px-1 py-1 text-center text-[9px] uppercase text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">Công</th>
                <th className="sticky top-0 z-30 min-w-[58px] border-b border-zinc-200 bg-zinc-50 px-1 py-1 text-center text-[9px] uppercase text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">Thiếu</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const missingDays = row.missingDays;
                return <tr key={row.userId}><th className="sticky left-0 z-20 border-b border-r border-zinc-200 bg-white px-3 py-1.5 dark:border-zinc-800 dark:bg-zinc-950"><UserProfilePopover assignee={{ id: row.userId, name: row.employeeName, department: row.departmentName }} trigger={<div className="cursor-pointer group text-left"><div className="max-w-[174px] truncate text-xs font-semibold text-zinc-900 dark:text-white group-hover:text-brand-600 dark:group-hover:text-brand-400 group-hover:underline transition-colors" title={row.employeeName}>{row.employeeName}</div><div className="max-w-[174px] truncate text-[10px] font-normal text-zinc-500" title={row.departmentName}>{row.departmentName}</div></div>} /></th>{row.days.map((day) => {
                  const loadingKey = `${row.userId}:${day.date}`;
                  return <AttendanceCell key={day.date} day={day} employeeName={row.employeeName} onAdjust={onAdjustDay ? () => onAdjustDay(row.userId, day.date) : undefined} isLoading={adjustmentLoadingKey === loadingKey} />;
                })}<td className="whitespace-nowrap border-b border-r border-zinc-200 px-3 text-center text-xs font-semibold text-brand-600 dark:border-zinc-800">{formatWorkDays(row.creditedDays)}</td><td className={`whitespace-nowrap border-b border-zinc-200 px-3 text-center text-xs font-semibold dark:border-zinc-800 ${missingDays > 0 ? "text-red-600" : "text-zinc-400"}`}>{formatWorkDays(missingDays)}</td></tr>;
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return <span className="inline-flex items-center gap-1.5"><span className={`h-3 w-3 rounded-sm ring-1 ring-black/5 ${className}`} />{label}</span>;
}
