"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CalendarCheck2,
  CalendarDays,
  Clock3,
  Home,
  RefreshCw,
} from "lucide-react";
import { MonthlyAttendanceMatrix } from "../bang-cong/MonthlyAttendanceMatrix";
import { MonthField } from "@/components/ui/date-field";
import { APP_UI } from "@/lib/app-ui";
import { formatWorkDays } from "@/lib/format";
import {
  getMonthlyTimesheetAction,
  type MonthlyTimesheetRow,
} from "@/modules/timekeeping/timesheet-actions";

function currentVietnamMonth() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  return `${year}-${month}`;
}

export default function MyTimesheetPage() {
  const [month, setMonth] = useState(currentVietnamMonth);
  const [row, setRow] = useState<MonthlyTimesheetRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    getMonthlyTimesheetAction(month, "self").then((result) => {
      if (!active) return;
      if (result.success) {
        setRow(result.data.rows[0] ?? null);
        setError(null);
      } else {
        setRow(null);
        setError(result.error);
      }
      setLoading(false);
    });
    return () => { active = false; };
  }, [month, reloadKey]);

  const missingDays = row?.missingDays ?? 0;

  const reload = () => {
    setLoading(true);
    setError(null);
    setReloadKey((value) => value + 1);
  };

  return (
    <div className="space-y-6">
        <MonthField
          id="my-timesheet-month"
          value={month}
          align="right"
          onChange={(val) => {
            setLoading(true);
            setError(null);
            setMonth(val);
          }}
          className="w-[140px]"
        />

      {loading ? (
        <StatePanel>Đang tải bảng công của bạn...</StatePanel>
      ) : error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-8 text-center dark:border-red-900 dark:bg-red-950/30">
          <p className="text-sm font-medium text-red-700 dark:text-red-300">{error}</p>
          <button type="button" onClick={reload} className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-brand-600 hover:underline">
            <RefreshCw className="h-4 w-4" /> Thử lại
          </button>
        </div>
      ) : !row ? (
        <StatePanel>Tài khoản chưa có dữ liệu hồ sơ nhân sự để lập bảng công.</StatePanel>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Summary label="Công dự kiến đã đến hạn" value={row.elapsedScheduledDays + row.calendarCreditDays} icon={CalendarDays} tone="brand" />
            <Summary label="Công ghi nhận" value={row.creditedDays} icon={CalendarCheck2} tone="blue" />
            <Summary label="Thiếu công" value={missingDays} icon={AlertTriangle} tone="red" />
            <Summary label="WFH đủ chấm công" value={row.remoteDays} icon={Home} tone="violet" />
            <Summary label="Tổng giờ" value={row.totalHours} icon={Clock3} tone="amber" />
          </div>

          <MonthlyAttendanceMatrix rows={[row]} variant="personal" />

        </>
      )}
    </div>
  );
}

function Summary({ label, value, icon: Icon, tone }: {
  label: string;
  value: number;
  icon: typeof CalendarCheck2;
  tone: "brand" | "blue" | "red" | "violet" | "amber";
}) {
  const tones = {
    brand: "text-brand-600 dark:text-brand-300",
    blue: "text-blue-600 dark:text-blue-300",
    red: "text-red-600 dark:text-red-300",
    violet: "text-violet-600 dark:text-violet-300",
    amber: "text-amber-600 dark:text-amber-300",
  } as const;
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4  dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex items-start justify-between gap-2">
        <div><p className="text-[11px] font-semibold uppercase text-zinc-500">{label}</p><p className="mt-2 text-2xl font-bold tabular-nums text-zinc-900 dark:text-white">{formatWorkDays(value)}</p></div>
        <Icon className={`h-5 w-5 shrink-0 ${tones[tone]}`} />
      </div>
    </div>
  );
}

function StatePanel({ children }: { children: React.ReactNode }) {
  return <div className="rounded-lg border border-zinc-200 bg-white p-12 text-center text-sm text-zinc-500  dark:border-zinc-800 dark:bg-zinc-950">{children}</div>;
}
