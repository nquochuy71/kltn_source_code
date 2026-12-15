"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, LoaderCircle, Plus, UserRound, X } from "lucide-react";
import { useDashboardQuery, useDashboardQueryCache } from "@/components/shell/DashboardQuerySession";
import { getCalendarFeedAction } from "../actions";
import type { CalCategory, CalItem, CalendarScopeOption } from "../service";
import { EventFormModal } from "./EventFormModal";

type ViewMode = "YEAR" | "MONTH" | "WEEK";
const categories: Array<{ id: CalCategory; label: string; color: string }> = [
  { id: "event", label: "Sự kiện", color: "bg-brand-500" }, { id: "task", label: "Việc", color: "bg-orange-500" }, { id: "contract", label: "Hợp đồng", color: "bg-violet-500" }, { id: "invoice", label: "Hóa đơn", color: "bg-emerald-500" }, { id: "leave", label: "Nghỉ phép", color: "bg-sky-500" }, { id: "holiday", label: "Ngày nghỉ", color: "bg-red-500" },
];
const classByCategory: Record<CalCategory, string> = { event: "bg-brand-50 text-brand-800 hover:bg-brand-100 dark:bg-brand-950/50 dark:text-brand-200", task: "bg-orange-50 text-orange-800 hover:bg-orange-100 dark:bg-orange-950/40 dark:text-orange-200", contract: "bg-violet-50 text-violet-800 hover:bg-violet-100 dark:bg-violet-950/40 dark:text-violet-200", invoice: "bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-200", leave: "bg-sky-50 text-sky-800 hover:bg-sky-100 dark:bg-sky-950/40 dark:text-sky-200", holiday: "bg-red-50 text-red-800 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-200" };
const dayNames = ["Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ Nhật"];
function key(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
function parse(date: string) { return new Date(`${date}T12:00:00`); }
function addDays(date: Date, days: number) { const next = new Date(date); next.setDate(next.getDate() + days); return next; }
function monday(date: Date) { const day = (date.getDay() + 6) % 7; return addDays(date, -day); }
function formatMonth(date: Date) { return new Intl.DateTimeFormat("vi-VN", { month: "long", year: "numeric" }).format(date); }

export function CalendarView() {
  const [cursor, setCursor] = useState(() => new Date());
  const [mode, setMode] = useState<ViewMode>("MONTH");
  const [scope, setScope] = useState<CalendarScopeOption>();
  const [personalOnly, setPersonalOnly] = useState(false);
  const [visibleCategories, setVisibleCategories] = useState<Set<CalCategory>>(() => new Set(categories.map((category) => category.id)));
  const [modal, setModal] = useState<{ date?: string; eventId?: string } | null>(null);
  const [dayDetails, setDayDetails] = useState<string | null>(null);
  const cache = useDashboardQueryCache();
  const router = useRouter();
  const searchParams = useSearchParams();
  const notificationEventId = searchParams.get("eventId");
  const activeModal = modal ?? (notificationEventId ? { eventId: notificationEventId } : null);

  function closeEvent() {
    setModal(null);
    if (notificationEventId) {
      const query = new URLSearchParams(searchParams.toString());
      query.delete("eventId");
      router.replace(query.size ? `/calendar?${query}` : "/calendar", { scroll: false });
    }
  }

  const range = useMemo(() => {
    if (mode === "YEAR") return { from: key(new Date(cursor.getFullYear(), 0, 1)), to: key(new Date(cursor.getFullYear(), 11, 31)) };
    if (mode === "WEEK") { const start = monday(cursor); return { from: key(start), to: key(addDays(start, 6)) }; }
    const start = monday(new Date(cursor.getFullYear(), cursor.getMonth(), 1));
    return { from: key(start), to: key(addDays(start, 41)) };
  }, [cursor, mode]);
  const loadCalendar = useCallback(async () => {
    const result = await getCalendarFeedAction({ ...range, scope, personalOnly });
    if (!result.success) throw new Error(result.error);
    return result.data;
  }, [range, scope, personalOnly]);
  const { data, error, loading, reload } = useDashboardQuery(
    "calendar", JSON.stringify([range.from, range.to, scope, personalOnly]), loadCalendar, true,
  );
  const allowedScopes: CalendarScopeOption[] = data?.allowedScopes ?? ["MINE"];
  const departments = data?.departments ?? [];

  const filtered = useMemo(() => data?.items.filter((item) => visibleCategories.has(item.category)) ?? [], [data, visibleCategories]);
  const byDate = useMemo(() => {
    const result: Record<string, CalItem[]> = {};
    for (const item of filtered) {
      const first = item.date < range.from ? range.from : item.date;
      const last = item.endDate ?? item.date;
      for (let day = parse(first); key(day) <= last && key(day) <= range.to; day = addDays(day, 1)) {
        (result[key(day)] ??= []).push(item);
      }
    }
    return result;
  }, [filtered, range]);
  const move = (amount: number) => setCursor((current) => mode === "YEAR" ? new Date(current.getFullYear() + amount, current.getMonth(), 1) : mode === "MONTH" ? new Date(current.getFullYear(), current.getMonth() + amount, 1) : addDays(current, amount * 7));
  const renderItem = (item: CalItem) => item.category === "event" && item.eventId ? <button key={item.key} type="button" onClick={() => setModal({ eventId: item.eventId })} className={`block w-full truncate rounded px-1.5 py-1 text-left text-[11px] font-medium ${classByCategory[item.category]}`} title={item.title}>{item.title}</button> : <Link key={item.key} href={item.link} className={`block truncate rounded px-1.5 py-1 text-[11px] font-medium ${classByCategory[item.category]}`} title={item.title}>{item.title}</Link>;

  return <>
    <section className="rounded-xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex flex-col gap-4 border-b border-zinc-200 p-4 dark:border-zinc-800 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-2"><button type="button" onClick={() => move(-1)} className="rounded-lg border border-zinc-200 p-2 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800" aria-label="Kỳ trước"><ChevronLeft className="h-4 w-4" /></button><button type="button" onClick={() => setCursor(new Date())} className="rounded-lg border border-zinc-200 px-3 py-2 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">Hôm nay</button><button type="button" onClick={() => move(1)} className="rounded-lg border border-zinc-200 p-2 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800" aria-label="Kỳ sau"><ChevronRight className="h-4 w-4" /></button><h2 className="ml-2 text-base font-bold capitalize text-zinc-900 dark:text-white">{mode === "YEAR" ? cursor.getFullYear() : formatMonth(cursor)}</h2></div>
        <div className="flex flex-wrap items-center gap-2"><div className="inline-flex rounded-lg border border-zinc-200 p-1 dark:border-zinc-700">{(["YEAR", "MONTH", "WEEK"] as ViewMode[]).map((value) => <button key={value} type="button" onClick={() => setMode(value)} className={`rounded-md px-3 py-1.5 text-xs font-semibold ${mode === value ? "bg-brand-500 text-white" : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"}`}>{value === "YEAR" ? "Năm" : value === "MONTH" ? "Tháng" : "Tuần"}</button>)}</div><button type="button" onClick={() => setModal({ date: key(cursor) })} className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-600"><Plus className="h-4 w-4" />Tạo sự kiện</button></div>
      </div>
      <div className="flex flex-col gap-3 border-b border-zinc-200 p-4 dark:border-zinc-800 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {allowedScopes.filter(option => option !== "MINE").map(option => (
            <button key={option} type="button"
              aria-pressed={!personalOnly && (scope ?? allowedScopes.at(-1)) === option}
              onClick={() => { setPersonalOnly(false); setScope(option); }}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${!personalOnly && (scope ?? allowedScopes.at(-1)) === option
                ? "bg-brand-500 text-white" : "bg-zinc-100 text-zinc-600"}`}>
              {option === "DEPARTMENT" ? "Nhóm phụ trách" : "Toàn công ty"}
            </button>
          ))}
          {allowedScopes.length > 1 && (
            <button type="button" aria-pressed={personalOnly} onClick={() => setPersonalOnly(value => !value)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold ${personalOnly
                ? "border-brand-300 bg-brand-50 text-brand-800" : "border-zinc-200 text-zinc-700"}`}>
              <UserRound className="h-3.5 w-3.5" />Chỉ lịch cá nhân
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {categories.map(category => (
            <label key={category.id} className="flex cursor-pointer items-center gap-1.5 text-xs text-zinc-600">
              <input type="checkbox" checked={visibleCategories.has(category.id)} onChange={() => setVisibleCategories(current => {
                const next = new Set(current);
                if (next.has(category.id)) next.delete(category.id);
                else next.add(category.id);
                return next;
              })} className="accent-brand-600" />
              <span className={`h-2 w-2 rounded-full ${category.color}`} />{category.label}
            </label>
          ))}
        </div>
      </div>
      {loading ? <div className="flex h-80 items-center justify-center text-sm text-zinc-500"><LoaderCircle className="mr-2 h-4 w-4 animate-spin" />Đang tải lịch…</div> : error ? <div role="alert" className="p-4 text-sm text-red-700">{error} <button type="button" onClick={reload} className="font-semibold underline">Thử lại</button></div> : mode === "YEAR" ? <YearGrid year={cursor.getFullYear()} items={byDate} onOpenDay={(date) => { setCursor(parse(date)); setMode("MONTH"); }} /> : <CalendarGrid start={mode === "WEEK" ? monday(cursor) : monday(new Date(cursor.getFullYear(), cursor.getMonth(), 1))} days={mode === "WEEK" ? 7 : 42} cursor={cursor} byDate={byDate} onOpenDay={(date) => setModal({ date })} onOpenDetails={(date) => setDayDetails(date)} renderItem={renderItem} />}
      <div className="flex flex-wrap gap-3 border-t border-zinc-200 p-3 text-xs text-zinc-500 dark:border-zinc-800">{categories.map((category) => <span key={category.id} className="flex items-center gap-1"><span className={`h-2.5 w-2.5 rounded-sm ${category.color}`} />{category.label}</span>)}</div>
    </section>
    <DayDetailsModal date={dayDetails} items={dayDetails ? byDate[dayDetails] ?? [] : []} renderItem={renderItem} onClose={() => setDayDetails(null)} onCreate={() => { if (dayDetails) setModal({ date: dayDetails }); setDayDetails(null); }} />
    {activeModal && <EventFormModal
      key={activeModal.eventId ? `event:${activeModal.eventId}` : `new:${activeModal.date ?? ""}`}
      eventId={activeModal.eventId}
      defaultDate={activeModal.date}
      departments={departments}
      canUseDepartment={departments.length > 0}
      canUseCompany={allowedScopes.includes("COMPANY")}
      onClose={closeEvent}
      onSaved={() => cache?.invalidate("calendar")}
    />}
  </>;
}

function CalendarGrid({ start, days, cursor, byDate, onOpenDay, onOpenDetails, renderItem }: { start: Date; days: number; cursor: Date; byDate: Record<string, CalItem[]>; onOpenDay: (date: string) => void; onOpenDetails: (date: string) => void; renderItem: (item: CalItem) => React.ReactNode }) {
  const today = key(new Date());
  return <div className="overflow-x-auto"><div className="min-w-[720px]"><div className="grid grid-cols-7 border-b border-zinc-200 dark:border-zinc-800">{dayNames.map((name) => <div key={name} className="px-2 py-2 text-center text-[11px] font-bold uppercase text-zinc-500">{name}</div>)}</div><div className="grid grid-cols-7">{Array.from({ length: days }, (_, index) => { const date = addDays(start, index); const dateKey = key(date); const outside = days > 7 && date.getMonth() !== cursor.getMonth(); const events = byDate[dateKey] ?? []; return <div key={dateKey} className={`min-h-28 border-b border-r border-zinc-100 p-1.5 dark:border-zinc-800 ${outside ? "bg-zinc-50/70 text-zinc-400 dark:bg-zinc-900/30" : ""}`}><button type="button" onClick={() => onOpenDay(dateKey)} className={`mb-1 flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold hover:bg-brand-100 hover:text-brand-700 ${dateKey === today ? "bg-brand-500 text-white hover:bg-brand-600 hover:text-white" : ""}`}>{date.getDate()}</button><div className="space-y-1">{events.slice(0, 3).map(renderItem)}{events.length > 3 && <button type="button" onClick={() => onOpenDetails(dateKey)} className="text-[11px] font-semibold text-brand-600">+ {events.length - 3} mục khác</button>}</div></div>; })}</div></div></div>;
}

function DayDetailsModal({ date, items, renderItem, onClose, onCreate }: { date: string | null; items: CalItem[]; renderItem: (item: CalItem) => React.ReactNode; onClose: () => void; onCreate: () => void }) {
  if (!date) return null;
  return <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Danh sách lịch trong ngày"><div className="w-full max-w-lg rounded-xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950"><div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4 dark:border-zinc-800"><div><h2 className="font-bold text-zinc-900 dark:text-white">Lịch ngày {new Intl.DateTimeFormat("vi-VN").format(parse(date))}</h2><p className="text-xs text-zinc-500">Toàn bộ sự kiện và deadline trong ngày</p></div><button type="button" onClick={onClose} className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800" aria-label="Đóng"><X className="h-5 w-5" /></button></div><div className="max-h-[60vh] space-y-2 overflow-y-auto p-5">{items.length ? items.map(renderItem) : <p className="py-6 text-center text-sm text-zinc-500">Ngày này không có mục lịch.</p>}</div><div className="flex justify-end gap-2 border-t border-zinc-200 px-5 py-4 dark:border-zinc-800"><button type="button" onClick={onClose} className="rounded-lg border border-zinc-200 px-4 py-2 text-sm font-semibold dark:border-zinc-700">Đóng</button><button type="button" onClick={onCreate} className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600"><Plus className="h-4 w-4" />Tạo sự kiện</button></div></div></div>;
}

function YearGrid({ year, items, onOpenDay }: { year: number; items: Record<string, CalItem[]>; onOpenDay: (date: string) => void }) {
  return <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 12 }, (_, month) => { const first = new Date(year, month, 1); const start = monday(first); return <div key={month} className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800"><h3 className="mb-2 text-sm font-bold capitalize text-zinc-800 dark:text-zinc-100">{new Intl.DateTimeFormat("vi-VN", { month: "long" }).format(first)}</h3><div className="grid grid-cols-7 gap-1">{Array.from({ length: 35 }, (_, index) => { const date = addDays(start, index); const dateKey = key(date); const count = (items[dateKey] ?? []).length; return <button key={dateKey} type="button" onClick={() => onOpenDay(dateKey)} className={`relative aspect-square rounded text-[10px] hover:bg-brand-50 dark:hover:bg-brand-950/40 ${date.getMonth() !== month ? "text-zinc-300" : "text-zinc-700 dark:text-zinc-200"}`}>{date.getDate()}{count > 0 && <span className="absolute bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-brand-500" />}</button>; })}</div></div>; })}</div>;
}
