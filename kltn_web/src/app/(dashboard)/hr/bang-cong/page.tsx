"use client";

import { useEffect, useMemo, useState, type ComponentProps } from "react";
import {
  AlertTriangle, BarChart3, CalendarCheck2, CalendarDays, Camera,
  Clock3, FileSpreadsheet, Home, PencilLine, Search, Users, X,
} from "lucide-react";
import * as XLSX from "xlsx";
import Image from "next/image";
import { toast } from "sonner";
import { DateField, MonthField } from "@/components/ui/date-field";
import { homNayIso, isoToVn } from "@/lib/date-vn";
import { formatWorkDays } from "@/lib/format";
import { ATTENDANCE_ISSUE_LABELS } from "@/modules/timekeeping/attendance-adjustment";
import {
  getDailyAttendanceAction,
  getMonthlyTimesheetAction,
  type DailyAttendanceRow,
  type MonthlyTimesheetRow,
} from "@/modules/timekeeping/timesheet-actions";
import type { DailyAttendanceStatus, DailyAttendanceSource, DailyWorkMode } from "@/modules/timekeeping/daily-attendance";
import { MonthlyAttendanceMatrix, type MonthlyAttendanceFilters } from "./MonthlyAttendanceMatrix";
import { AttendanceAdjustmentModal } from "./AttendanceAdjustmentModal";
import { UserProfilePopover } from "@/components/ui/UserProfilePopover";
import { NumberedPagination } from "@/components/ui/numbered-pagination";

type ViewMode = "daily" | "monthly";

const STATUS_META: Record<DailyAttendanceStatus, { label: string; className: string }> = {
  ON_TIME: { label: "Đúng giờ", className: "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950/40 dark:text-emerald-300" },
  LATE: { label: "Đi muộn", className: "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-950/40 dark:text-amber-300" },
  NEEDS_REVIEW: { label: "Cần kiểm tra", className: "bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-950/40 dark:text-red-300" },
  REJECTED: { label: "Không công nhận", className: "bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-950/40 dark:text-rose-300" },
  WFH_APPROVED: { label: "WFH đã duyệt", className: "bg-violet-50 text-violet-700 ring-violet-600/20 dark:bg-violet-950/40 dark:text-violet-300" },
  PAID_LEAVE: { label: "Phép năm", className: "bg-blue-50 text-blue-700 ring-blue-600/20 dark:bg-blue-950/40 dark:text-blue-300" },
  OTHER_LEAVE: { label: "Nghỉ khác", className: "bg-orange-50 text-orange-700 ring-orange-600/20 dark:bg-orange-950/40 dark:text-orange-300" },
  DAY_OFF: { label: "Ngày nghỉ", className: "bg-zinc-100 text-zinc-700 ring-zinc-500/20 dark:bg-zinc-800 dark:text-zinc-300" },
  ABSENT: { label: "Vắng mặt", className: "bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-950/40 dark:text-rose-300" },
  NOT_CHECKED_IN: { label: "Chưa check-in", className: "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-950/40 dark:text-sky-300" },
  NOT_DUE: { label: "Chưa đến ngày", className: "bg-zinc-100 text-zinc-600 ring-zinc-500/20 dark:bg-zinc-800 dark:text-zinc-400" },
};

const SOURCE_LABELS: Record<DailyAttendanceSource, string> = {
  GPS_AUTO: "GPS tự động", WEB: "Web", MANUAL_ADJUSTMENT: "Điều chỉnh", APPROVED_REQUEST: "Đơn đã duyệt", NONE: "—",
};

const WORK_MODE_LABELS: Record<DailyWorkMode, string> = {
  OFFICE: "Tại văn phòng", OUTSIDE_GEOFENCE: "Ngoài phạm vi", WFH: "WFH đã duyệt", LEAVE: "Nghỉ", NONE: "—",
};

function currentVietnamMonth() {
  return homNayIso().slice(0, 7);
}

function formatTime(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(new Date(value));
}

function safeExcelText(value: string) {
  return /^[=+\-@]/.test(value) ? `'${value}` : value;
}

function monthlyDayExcelValue(day: MonthlyTimesheetRow["days"][number]) {
  const timeRange = `${formatTime(day.checkInTime)}-${formatTime(day.checkOutTime)}`;
  if (day.status === "WFH_APPROVED") return `WFH ${timeRange} (${formatWorkDays(day.creditedDays)} công)`;
  if (day.status === "ON_TIME" || day.status === "LATE") return `${timeRange} (${formatWorkDays(day.creditedDays)} công)`;
  if (day.status === "NEEDS_REVIEW") {
    return day.statusDetail?.includes("WFH") ? `WFH thiếu chấm công: ${timeRange}` : `Cần kiểm tra: ${timeRange}`;
  }
  if (day.status === "PAID_LEAVE") return `Phép (${formatWorkDays(day.creditedDays)} công)`;
  if (day.status === "OTHER_LEAVE") return "Nghỉ";
  if (day.status === "REJECTED") return "Không công nhận";
  if (day.status === "DAY_OFF") {
    if (day.dayOffKind === "HOLIDAY") return `Lễ (${formatWorkDays(day.creditedDays)} công)`;
    if (day.dayOffKind === "COMPANY_OFF") return `Nghỉ công ty (${formatWorkDays(day.creditedDays)} công)`;
    return day.dayOffKind === null ? day.statusDetail ?? "" : "";
  }
  if (day.status === "ABSENT") return day.statusDetail?.includes("WFH") ? "Vắng - WFH thiếu chấm công" : "Vắng";
  if (day.status === "NOT_CHECKED_IN") return day.statusDetail?.includes("WFH") ? "WFH - Chưa check-in" : "Chưa check-in";
  return "";
}

function downloadWorkbook(rows: Record<string, string | number>[], sheetName: string, fileName: string, widths: number[]) {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet["!cols"] = widths.map((wch) => ({ wch }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  XLSX.writeFile(workbook, fileName, { compression: true });
}

export default function AttendanceManagementPage() {
  const today = homNayIso();
  const [viewMode, setViewMode] = useState<ViewMode>("daily");
  const [date, setDate] = useState(homNayIso);
  const [dailyRows, setDailyRows] = useState<DailyAttendanceRow[]>([]);
  const [dailyLoading, setDailyLoading] = useState(true);
  const [dailyError, setDailyError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("ALL");
  const [status, setStatus] = useState<DailyAttendanceStatus | "ALL">("ALL");
  const [onlyNeedsReview, setOnlyNeedsReview] = useState(false);
  const [dailyPage, setDailyPage] = useState(1);
  const [dailyPageSize, setDailyPageSize] = useState(10);
  const [canManageAttendance, setCanManageAttendance] = useState(false);
  const [adjustmentTarget, setAdjustmentTarget] = useState<{ date: string; row: DailyAttendanceRow } | null>(null);
  const [adjustmentLoadingKey, setAdjustmentLoadingKey] = useState<string | null>(null);
  const [photoPreview, setPhotoPreview] = useState<{ url: string; label: string } | null>(null);

  const [month, setMonth] = useState(currentVietnamMonth);
  const [monthlyRows, setMonthlyRows] = useState<MonthlyTimesheetRow[]>([]);
  const [monthlyFilters, setMonthlyFilters] = useState<MonthlyAttendanceFilters>({ query: "", department: "ALL", onlyMissing: false });
  const [scheduledDays, setScheduledDays] = useState(0);
  const [elapsedScheduledDays, setElapsedScheduledDays] = useState(0);
  const [monthlyLoading, setMonthlyLoading] = useState(true);
  const [monthlyError, setMonthlyError] = useState<string | null>(null);

  useEffect(() => {
    if (viewMode !== "daily") return;
    let active = true;
    getDailyAttendanceAction(date).then((result) => {
      if (!active) return;
      if (result.success) {
        setDailyRows(result.data.rows);
        setCanManageAttendance(result.data.canManageAttendance);
        setDailyError(null);
      } else setDailyError(result.error);
      setDailyLoading(false);
    });
    return () => { active = false; };
  }, [date, viewMode]);

  useEffect(() => {
    if (viewMode !== "monthly") return;
    let active = true;
    getMonthlyTimesheetAction(month).then((result) => {
      if (!active) return;
      if (result.success) {
        setMonthlyRows(result.data.rows);
        setScheduledDays(result.data.scheduledDays);
        setElapsedScheduledDays(result.data.elapsedScheduledDays);
        setMonthlyError(null);
      } else setMonthlyError(result.error);
      setMonthlyLoading(false);
    });
    return () => { active = false; };
  }, [month, viewMode]);

  const departments = useMemo(
    () => [...new Map(dailyRows.map((row) => [row.departmentId || row.departmentName, row.departmentName])).entries()]
      .sort((left, right) => left[1].localeCompare(right[1], "vi")),
    [dailyRows],
  );

  const filteredDailyRows = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase("vi");
    return dailyRows.filter((row) => {
      const matchesQuery = !normalizedQuery || `${row.employeeName} ${row.employeeCode} ${row.departmentName}`.toLocaleLowerCase("vi").includes(normalizedQuery);
      const matchesDepartment = department === "ALL" || (row.departmentId || row.departmentName) === department;
      const matchesStatus = status === "ALL" || row.status === status;
      return matchesQuery && matchesDepartment && matchesStatus && (!onlyNeedsReview || row.requiresReview);
    });
  }, [dailyRows, department, onlyNeedsReview, query, status]);

  const monthlyDepartments = useMemo(() => [...new Set(monthlyRows.map((row) => row.departmentName))]
    .sort((left, right) => left.localeCompare(right, "vi")), [monthlyRows]);
  const filteredMonthlyRows = useMemo(() => {
    const { department, onlyMissing, query } = monthlyFilters;
    const search = query.trim().toLocaleLowerCase("vi");
    return monthlyRows.filter((row) => (department === "ALL" || row.departmentName === department)
      && (!onlyMissing || row.missingDays > 0)
      && (!search || `${row.employeeName} ${row.employeeCode} ${row.departmentName}`.toLocaleLowerCase("vi").includes(search)));
  }, [monthlyFilters, monthlyRows]);

  const dailyTotalPages = Math.max(1, Math.ceil(filteredDailyRows.length / dailyPageSize));
  const currentDailyPage = Math.min(dailyPage, dailyTotalPages);
  const visibleDailyRows = filteredDailyRows.slice((currentDailyPage - 1) * dailyPageSize, currentDailyPage * dailyPageSize);

  const dailyCounts = useMemo(() => dailyRows.reduce<Record<DailyAttendanceStatus, number>>((counts, row) => {
    counts[row.status] += 1;
    return counts;
  }, {
    ON_TIME: 0, LATE: 0, NEEDS_REVIEW: 0, REJECTED: 0, WFH_APPROVED: 0, PAID_LEAVE: 0,
    OTHER_LEAVE: 0, DAY_OFF: 0, ABSENT: 0, NOT_CHECKED_IN: 0, NOT_DUE: 0,
  }), [dailyRows]);

  const monthlyTotals = useMemo(() => monthlyRows.reduce((summary, row) => ({
    hours: summary.hours + row.totalHours,
    absences: summary.absences + row.absentDays,
    credited: summary.credited + row.creditedDays,
  }), { hours: 0, absences: 0, credited: 0 }), [monthlyRows]);

  const reloadDaily = () => {
    setDailyLoading(true);
    setDailyError(null);
    getDailyAttendanceAction(date).then((result) => {
      if (result.success) {
        setDailyRows(result.data.rows);
        setCanManageAttendance(result.data.canManageAttendance);
      } else setDailyError(result.error);
      setDailyLoading(false);
    });
  };

  const reloadMonthly = () => {
    setMonthlyLoading(true);
    setMonthlyError(null);
    getMonthlyTimesheetAction(month).then((result) => {
      if (result.success) {
        setMonthlyRows(result.data.rows);
        setScheduledDays(result.data.scheduledDays);
        setElapsedScheduledDays(result.data.elapsedScheduledDays);
      } else setMonthlyError(result.error);
      setMonthlyLoading(false);
    });
  };

  const openMonthlyAdjustment = async (userId: string, selectedDate: string) => {
    const loadingKey = `${userId}:${selectedDate}`;
    setAdjustmentLoadingKey(loadingKey);
    const result = await getDailyAttendanceAction(selectedDate);
    setAdjustmentLoadingKey(null);

    if (!result.success) {
      toast.error(result.error);
      return;
    }

    const row = result.data.rows.find((item) => item.userId === userId);
    if (!row) {
      toast.error("Không tìm thấy bản ghi chấm công của nhân viên trong ngày đã chọn.");
      return;
    }
    if (!row.canManageAdjustment) {
      toast.error("Bạn không có quyền điều chỉnh chấm công của nhân viên này.");
      return;
    }

    setAdjustmentTarget({ date: selectedDate, row });
  };

  const exportDailyExcel = () => {
    if (!filteredDailyRows.length) { toast.error("Không có dữ liệu chấm công theo ngày để xuất."); return; }
    downloadWorkbook(filteredDailyRows.map((row) => ({
      "Mã nhân viên": safeExcelText(row.employeeCode), "Họ tên": safeExcelText(row.employeeName),
      "Phòng ban": safeExcelText(row.departmentName), "Trạng thái": STATUS_META[row.status].label,
      "Chi tiết": safeExcelText(row.statusDetail ?? ""), "Check-in": formatTime(row.checkInTime),
      "Check-out": formatTime(row.checkOutTime), "Nguồn ghi nhận": SOURCE_LABELS[row.source],
      "Hình thức làm việc": WORK_MODE_LABELS[row.workMode], "Về sớm": row.isEarlyLeave ? "Có" : "Không",
      "Cảnh báo": safeExcelText(row.issues.map((issue) => ATTENDANCE_ISSUE_LABELS[issue]).join(", ")),
      "Kết quả xử lý": row.reviewDecision === "APPROVED" ? "Đã chấp nhận" : row.reviewDecision === "REJECTED" ? "Không công nhận" : "Chưa xử lý",
      "Người xử lý": safeExcelText(row.reviewedByName ?? ""), "Lý do xử lý": safeExcelText(row.reviewReason ?? ""),
      "Tổng giờ": row.totalHours,
    })), "Chấm công ngày", `cham-cong-ngay-${date}.xlsx`, [15, 24, 28, 18, 28, 12, 12, 18, 22, 12, 24, 18, 22, 32, 12]);
    toast.success(`Đã xuất bảng chấm công ngày ${isoToVn(date)}.`);
  };

  const exportMonthlyExcel = () => {
    if (!filteredMonthlyRows.length) { toast.error("Không có dữ liệu bảng công tháng phù hợp với bộ lọc."); return; }
    const dayCount = filteredMonthlyRows[0].days.length;
    downloadWorkbook(filteredMonthlyRows.map((row) => {
      const dailyColumns = Object.fromEntries(
        row.days.map((day) => [`Ngày ${day.date.slice(-2)}`, safeExcelText(monthlyDayExcelValue(day))]),
      );
      return {
        "Mã nhân viên": safeExcelText(row.employeeCode),
        "Họ tên": safeExcelText(row.employeeName),
        "Phòng ban": safeExcelText(row.departmentName),
        ...dailyColumns,
        "Công chuẩn": row.scheduledDays,
        "Tại văn phòng": row.presentDays,
        "WFH đủ chấm công": row.remoteDays,
        "Phép hưởng công": row.paidLeaveDays,
        "Nghỉ khác": row.otherLeaveDays,
        "Vắng/Thiếu chấm công": row.absentDays,
        "Công ghi nhận": row.creditedDays,
        "Công nghỉ chung": row.calendarCreditDays,
        "Thiếu công": row.missingDays,
        "Đi muộn": row.lateCount,
        "Về sớm": row.earlyLeaveCount,
        "Tổng giờ": row.totalHours,
      };
    }), "Bảng công tháng", `bang-cong-thang-${month}.xlsx`, [15, 24, 28, ...Array(dayCount).fill(18), 14, 16, 20, 18, 14, 22, 18, 18, 14, 12, 12, 14]);
    toast.success(`Đã xuất bảng công tháng ${month}.`);
  };

  return (
    <div className="space-y-6">

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex w-fit shrink-0 items-center gap-1 rounded-lg border border-zinc-200 bg-white p-1 dark:border-zinc-800 dark:bg-zinc-950">
          <TabButton active={viewMode === "daily"} onClick={() => setViewMode("daily")} icon={CalendarDays}>Theo ngày</TabButton>
          <TabButton active={viewMode === "monthly"} onClick={() => setViewMode("monthly")} icon={BarChart3}>Theo tháng</TabButton>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
          {viewMode === "daily" ? (
            <div className="flex items-center gap-2">
              <label htmlFor="attendance-date" className="whitespace-nowrap text-xs font-semibold text-zinc-700">Ngày xem</label>
              <DateField id="attendance-date" value={date} max={today} align="right" className="w-[180px]" onChange={(nextDate) => {
                  if (!nextDate) return;
                  setDailyLoading(true); setDailyError(null); setDailyPage(1); setDate(nextDate);
                }} />
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <label htmlFor="timesheet-month" className="whitespace-nowrap text-xs font-semibold text-zinc-700">Kỳ công</label>
              <MonthField id="timesheet-month" value={month} align="right" className="w-[140px]" onChange={(nextMonth) => {
                setMonthlyLoading(true); setMonthlyError(null); setMonth(nextMonth);
              }} />
            </div>
          )}
          <button type="button" onClick={viewMode === "daily" ? exportDailyExcel : exportMonthlyExcel}
            disabled={viewMode === "daily" ? dailyLoading || Boolean(dailyError) || !filteredDailyRows.length : monthlyLoading || Boolean(monthlyError) || !filteredMonthlyRows.length}
            className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50">
            <FileSpreadsheet className="h-4 w-4" /> Xuất Excel
          </button>
        </div>
      </div>

      {viewMode === "daily" ? (
        <>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Summary label="Đi muộn" value={dailyCounts.LATE} icon={Clock3} tone="amber" />
            <Summary label="WFH đã duyệt" value={dailyCounts.WFH_APPROVED} icon={Home} tone="violet" />
            <Summary label={date === today ? "Chưa check-in" : "Vắng mặt"} value={date === today ? dailyCounts.NOT_CHECKED_IN : dailyCounts.ABSENT + dailyCounts.REJECTED} icon={AlertTriangle} tone="red" />
            <Summary label="Tổng nhân sự" value={dailyRows.length} icon={Users} tone="brand" />
          </div>

          <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="mb-4 grid gap-3 md:grid-cols-[minmax(260px,1fr)_220px_200px_auto]">
              <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" /><input value={query} onChange={(event) => { setQuery(event.target.value); setDailyPage(1); }} placeholder="Tìm nhân viên, mã hoặc phòng ban..." className="h-9 w-full rounded-lg border border-zinc-200 bg-white pl-9 pr-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/30 dark:border-zinc-800 dark:bg-zinc-950" /></div>
              <select aria-label="Lọc theo phòng ban" value={department} onChange={(event) => { setDepartment(event.target.value); setDailyPage(1); }} className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm focus:ring-2 focus:ring-brand-500 dark:border-zinc-800 dark:bg-zinc-950"><option value="ALL">Tất cả phòng ban</option>{departments.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
              <select aria-label="Lọc theo trạng thái" value={status} onChange={(event) => { setStatus(event.target.value as DailyAttendanceStatus | "ALL"); setDailyPage(1); }} className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm focus:ring-2 focus:ring-brand-500 dark:border-zinc-800 dark:bg-zinc-950"><option value="ALL">Tất cả trạng thái</option>{Object.entries(STATUS_META).map(([value, meta]) => <option key={value} value={value}>{meta.label}</option>)}</select>
              <label className="flex h-9 items-center gap-2 whitespace-nowrap rounded-lg border border-zinc-200 px-3 text-sm text-zinc-700 dark:border-zinc-800 dark:text-zinc-300"><input type="checkbox" checked={onlyNeedsReview} onChange={(event) => { setOnlyNeedsReview(event.target.checked); setDailyPage(1); }} className="h-4 w-4 rounded border-zinc-300 text-brand-500 focus:ring-brand-500" />Chỉ cần xử lý</label>
            </div>

            {dailyLoading ? <TableMessage>Đang tải chấm công theo ngày...</TableMessage>
              : dailyError ? <ErrorMessage message={dailyError} onRetry={reloadDaily} />
              : filteredDailyRows.length === 0 ? <TableMessage>Không tìm thấy nhân viên phù hợp với bộ lọc.</TableMessage>
              : <DailyTable rows={visibleDailyRows} canManage={canManageAttendance} onViewPhoto={setPhotoPreview} onAdjust={(row) => setAdjustmentTarget({ date, row })} />}

            {!dailyError && <div className="mt-3 grid items-center gap-3 border-t border-zinc-100 pt-3 sm:grid-cols-[1fr_auto_1fr] dark:border-zinc-800">
              <span className="text-center text-xs text-zinc-500 sm:text-left">Tổng cộng {filteredDailyRows.length} bản ghi</span>
              <NumberedPagination page={currentDailyPage} totalPages={dailyTotalPages} disabled={dailyLoading} onChange={setDailyPage} />
              <label className="flex items-center justify-center gap-2 text-xs text-zinc-500 sm:justify-end">Số dòng
                <select aria-label="Số dòng mỗi trang" value={dailyPageSize} disabled={dailyLoading} onChange={(event) => { setDailyPageSize(Number(event.target.value)); setDailyPage(1); }} className="h-8 rounded-md border border-zinc-200 bg-transparent px-2 text-xs dark:border-zinc-800">
                  {[10, 25, 50, 100].map(size => <option key={size} value={size}>{size}</option>)}
                </select>
              </label>
            </div>}
          </div>
        </>
      ) : (
        <MonthlyView rows={filteredMonthlyRows} totalEmployees={monthlyRows.length}
          filters={{ value: monthlyFilters, departments: monthlyDepartments, onChange: setMonthlyFilters }}
          scheduledDays={scheduledDays} elapsedScheduledDays={elapsedScheduledDays} totals={monthlyTotals} loading={monthlyLoading} error={monthlyError}
          onRetry={reloadMonthly}
          onAdjustDay={openMonthlyAdjustment} adjustmentLoadingKey={adjustmentLoadingKey} />
      )}

      {photoPreview && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label={photoPreview.label} onClick={() => setPhotoPreview(null)}><div className="relative max-h-[90vh] max-w-3xl overflow-hidden rounded-lg bg-zinc-950 p-2 shadow-2xl" onClick={(event) => event.stopPropagation()}><button type="button" onClick={() => setPhotoPreview(null)} aria-label="Đóng ảnh selfie" className="absolute right-3 top-3 z-10 rounded-lg bg-black/60 p-2 text-white hover:bg-black/80"><X className="h-5 w-5" /></button><Image unoptimized width={960} height={720} src={photoPreview.url} alt={photoPreview.label} className="max-h-[84vh] w-auto rounded-lg object-contain" /></div></div>}
      {adjustmentTarget && <AttendanceAdjustmentModal date={adjustmentTarget.date} row={adjustmentTarget.row} onClose={() => setAdjustmentTarget(null)} onSaved={() => { setAdjustmentTarget(null); reloadDaily(); reloadMonthly(); }} />}
    </div>
  );
}

function DailyTable({ rows, canManage, onViewPhoto, onAdjust }: {
  rows: DailyAttendanceRow[];
  canManage: boolean;
  onViewPhoto: (photo: { url: string; label: string }) => void;
  onAdjust: (row: DailyAttendanceRow) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-zinc-100 dark:border-zinc-900">
      <table className={`w-full ${canManage ? "min-w-[1460px]" : "min-w-[1320px]"} text-left text-sm text-zinc-800 dark:text-zinc-200`}>
        <thead className="border-b border-zinc-100 bg-zinc-50/80 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/50">
          <tr>
            <th scope="col" className="px-3 py-2 font-semibold">Nhân viên</th>
            <th scope="col" className="w-24 whitespace-nowrap px-3 py-2 font-semibold">Mã NV</th>
            <th scope="col" className="px-3 py-2 font-semibold">Phòng ban</th>
            <th scope="col" className="px-3 py-2 font-semibold">Trạng thái</th>
            <th scope="col" className="px-3 py-2 text-center font-semibold">Check-in</th>
            <th scope="col" className="px-3 py-2 text-center font-semibold">Check-out</th>
            <th scope="col" className="px-3 py-2 font-semibold">Nguồn ghi nhận</th>
            <th scope="col" className="px-3 py-2 font-semibold">Hình thức làm việc</th>
            <th scope="col" className="px-3 py-2 text-center font-semibold">Selfie</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Tổng giờ</th>
            {canManage && <th scope="col" className="w-16 whitespace-nowrap px-3 py-2 text-right font-semibold">Xử lý</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
          {rows.map(row => {
            const meta = STATUS_META[row.status];
            const statusIssues = row.issues.filter(issue => issue !== "OUTSIDE_GEOFENCE");
            const canAdjust = row.canManageAdjustment && !["DAY_OFF", "PAID_LEAVE", "OTHER_LEAVE", "NOT_DUE"].includes(row.status);
            const actionLabel = row.requiresReview ? "Xử lý" : "Điều chỉnh";
            const { checkInPhoto, checkOutPhoto } = row;
            return (
              <tr key={row.userId} className={row.requiresReview ? "bg-amber-50/40 hover:bg-amber-50/70 dark:bg-amber-950/10 dark:hover:bg-amber-950/20" : "hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40"}>
                <td className="px-3 py-2.5">
                  <UserProfilePopover
                    assignee={{ id: row.userId, name: row.employeeName, department: row.departmentName }}
                    className="focus-visible:underline"
                    trigger={<span className="font-medium text-zinc-900 transition-colors hover:text-brand-600 hover:underline dark:text-white dark:hover:text-brand-400">{row.employeeName}</span>}
                  />
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs text-zinc-500">{row.employeeCode}</td>
                <td className="px-3 py-2.5 text-zinc-600 dark:text-zinc-300">{row.departmentName}</td>
                <td className="px-3 py-2.5">
                  <span className={`inline-flex rounded-md px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${meta.className}`}>{meta.label}</span>
                  {statusIssues.length > 0 && (
                    <div className="mt-1 max-w-60 text-xs text-amber-700 dark:text-amber-300">{statusIssues.map(issue => ATTENDANCE_ISSUE_LABELS[issue]).join(" · ")}</div>
                  )}
                  {row.reviewDecision && (
                    <div className="mt-1 max-w-60 truncate text-xs text-zinc-500" title={row.reviewReason ?? undefined}>
                      {row.reviewDecision === "APPROVED" ? "Đã xử lý" : "Không công nhận"} · {row.reviewedByName}
                    </div>
                  )}
                </td>
                <td className={`px-3 py-2.5 text-center font-mono font-semibold ${row.status === "LATE" ? "text-amber-600" : "text-zinc-700 dark:text-zinc-200"}`}>
                  {formatTime(row.checkInTime)}
                </td>
                <td className="px-3 py-2.5 text-center font-mono text-zinc-700 dark:text-zinc-200">
                  {formatTime(row.checkOutTime)}
                  {row.isEarlyLeave && <div className="text-xs text-amber-600">Về sớm</div>}
                </td>
                <td className="px-3 py-2.5 text-zinc-600 dark:text-zinc-300">{SOURCE_LABELS[row.source]}</td>
                <td className={`px-3 py-2.5 ${row.workMode === "OUTSIDE_GEOFENCE" ? "font-semibold text-red-600" : "text-zinc-600 dark:text-zinc-300"}`}>
                  {WORK_MODE_LABELS[row.workMode]}
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex justify-center gap-1.5">
                    {checkInPhoto && <PhotoButton label="Ảnh vào" onClick={() => onViewPhoto({ url: checkInPhoto, label: `Selfie check-in của ${row.employeeName}` })} />}
                    {checkOutPhoto && <PhotoButton label="Ảnh ra" onClick={() => onViewPhoto({ url: checkOutPhoto, label: `Selfie check-out của ${row.employeeName}` })} />}
                    {!checkInPhoto && !checkOutPhoto && <span className="text-zinc-400">—</span>}
                  </div>
                </td>
                <td className="px-3 py-2.5 text-right font-semibold text-zinc-900 dark:text-white">
                  {row.totalHours ? `${row.totalHours.toLocaleString("vi-VN")} giờ` : "—"}
                </td>
                {canManage && (
                  <td className="px-3 py-2.5 text-right">
                    {canAdjust ? (
                      <button
                        type="button"
                        title={actionLabel}
                        aria-label={`${actionLabel} chấm công của ${row.employeeName}`}
                        onClick={() => onAdjust(row)}
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-brand-500 ${row.requiresReview ? "bg-brand-500 text-white hover:bg-brand-600" : "border border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"}`}
                      >
                        <PencilLine className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : <span className="text-zinc-400">—</span>}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PhotoButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} title={label} aria-label={label} className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-600 dark:border-zinc-700 dark:hover:bg-brand-950/40"><Camera className="h-4 w-4" /></button>;
}

function MonthlyView({ rows, totalEmployees, filters, scheduledDays, elapsedScheduledDays, totals, loading, error, onRetry, onAdjustDay, adjustmentLoadingKey }: {
  rows: MonthlyTimesheetRow[];
  totalEmployees: number;
  filters: ComponentProps<typeof MonthlyAttendanceMatrix>["filters"];
  scheduledDays: number;
  elapsedScheduledDays: number;
  totals: { hours: number; absences: number; credited: number };
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onAdjustDay: (userId: string, date: string) => void;
  adjustmentLoadingKey: string | null;
}) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Summary label="Nhân sự" value={totalEmployees} icon={Users} tone="brand" />
        <Summary label="Công chuẩn tháng" value={scheduledDays} icon={CalendarCheck2} tone="blue" />
        <Summary label="Ngày đã đến hạn" value={elapsedScheduledDays} icon={CalendarDays} tone="amber" />
        <Summary label="Tổng giờ ghi nhận" value={Math.round(totals.hours * 10) / 10} icon={Clock3} tone="violet" />
      </div>

      {loading ? (
        <div className="rounded-lg border border-zinc-200 bg-white  dark:border-zinc-800 dark:bg-zinc-950">
          <TableMessage>Đang tổng hợp ma trận chấm công...</TableMessage>
        </div>
      ) : error ? (
        <div className="rounded-lg border border-zinc-200 bg-white  dark:border-zinc-800 dark:bg-zinc-950">
          <ErrorMessage message={error} onRetry={onRetry} />
        </div>
      ) : totalEmployees === 0 ? (
        <div className="rounded-lg border border-zinc-200 bg-white  dark:border-zinc-800 dark:bg-zinc-950">
          <TableMessage>Chưa có hồ sơ nhân sự để lập bảng công.</TableMessage>
        </div>
      ) : (
        <MonthlyAttendanceMatrix rows={rows} filters={filters} onAdjustDay={onAdjustDay} adjustmentLoadingKey={adjustmentLoadingKey} />
      )}

    </div>
  );
}

function TabButton({ active, onClick, icon: Icon, children }: { active: boolean; onClick: () => void; icon: typeof CalendarDays; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className={`inline-flex h-9 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors ${active ? "bg-brand-500 text-white " : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-900"}`}><Icon className="h-4 w-4" />{children}</button>;
}

function Summary({ label, value, icon: Icon, tone }: { label: string; value: number; icon: typeof Users; tone: "brand" | "amber" | "violet" | "blue" | "orange" | "zinc" | "red" }) {
  const tones = { brand: "text-brand-600 dark:text-brand-300", amber: "text-amber-600 dark:text-amber-300", violet: "text-violet-600 dark:text-violet-300", blue: "text-blue-600 dark:text-blue-300", orange: "text-orange-600 dark:text-orange-300", zinc: "text-zinc-600 dark:text-zinc-300", red: "text-red-600 dark:text-red-300" } as const;
  return <div className="rounded-lg border border-zinc-200 bg-white p-4  dark:border-zinc-800 dark:bg-zinc-950"><div className="flex items-start justify-between gap-2"><div><p className="text-[11px] font-semibold uppercase text-zinc-500">{label}</p><p className="mt-2 text-2xl font-bold text-zinc-900 dark:text-white">{value.toLocaleString("vi-VN")}</p></div><Icon className={`h-5 w-5 shrink-0 ${tones[tone]}`} /></div></div>;
}

function TableMessage({ children }: { children: React.ReactNode }) {
  return <div className="p-12 text-center text-sm text-zinc-500">{children}</div>;
}

function ErrorMessage({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <div className="p-12 text-center"><p className="text-sm font-medium text-red-600">{message}</p><button type="button" onClick={onRetry} className="mt-3 text-sm font-semibold text-brand-600 hover:underline">Thử lại</button></div>;
}
