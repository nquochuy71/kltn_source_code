"use client";

import { Fragment, useCallback, useEffect, useState, type FormEvent } from "react";
import { CalendarDays, FileText, Plus, Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/common/ConfirmProvider";
import { DateField } from "@/components/ui/date-field";
import { homNayIso, isoToVn } from "@/lib/date-vn";
import {
  deleteWorkCalendarExceptionAction,
  getWorkCalendarConfigurationAction,
  saveWorkCalendarExceptionAction,
  type SaveCalendarExceptionInput,
} from "@/modules/timekeeping/configuration-actions";

type CalendarRow = {
  id: string;
  date: string;
  endDate: string | null;
  name: string;
  type: SaveCalendarExceptionInput["type"];
  isPaid: boolean;
  workCredit: number | null;
  note: string | null;
};
type EntryType = SaveCalendarExceptionInput["type"];
type Editor = { id: string | null; values: SaveCalendarExceptionInput; entryType: EntryType | "" };

const ENTRY_TYPES: { value: EntryType; label: string }[] = [
  { value: "HOLIDAY", label: "Nghỉ lễ" },
  { value: "COMPANY_OFF", label: "Nghỉ công ty" },
  { value: "WORKING_DAY", label: "Ngày làm bù" },
];

const LINE_INPUT = "h-9 w-full border-0 border-b border-zinc-300 bg-transparent px-1 text-sm text-zinc-900 outline-none focus:border-brand-500 dark:border-zinc-700 dark:text-white";
const DATE_FIELD_LINE = "min-w-36 [&_input]:rounded-none [&_input]:border-0 [&_input]:border-b [&_input]:border-zinc-300 [&_input]:bg-transparent [&_input]:px-1 [&_input]:focus:ring-0 dark:[&_input]:border-zinc-700";
const ACTION_FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500";

export default function WorkCalendarConfigurationPage() {
  const confirm = useConfirm();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [today, setToday] = useState(homNayIso);
  const [rows, setRows] = useState<CalendarRow[]>([]);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await getWorkCalendarConfigurationAction(year);
    if (result.success) { setRows(result.data as CalendarRow[]); setToday(result.today); }
    else setError(result.error);
    setLoading(false);
  }, [year]);

  useEffect(() => {
    let active = true;
    getWorkCalendarConfigurationAction(year).then((result) => {
      if (!active) return;
      if (result.success) { setRows(result.data as CalendarRow[]); setToday(result.today); }
      else setError(result.error);
      setLoading(false);
    });
    return () => { active = false; };
  }, [year]);

  const updateEditor = (patch: Partial<SaveCalendarExceptionInput>) => {
    setEditor((current) => current ? { ...current, values: { ...current.values, ...patch } } : null);
  };

  const add = () => {
    if (year < Number(today.slice(0, 4))) return;
    const date = today.startsWith(`${year}-`) ? today : `${year}-01-01`;
    setNoteOpen(false);
    setEditor({
      id: null,
      entryType: "",
      values: { date, endDate: date, name: "", type: "HOLIDAY", isPaid: true, workCredit: 1, note: "" },
    });
  };

  const edit = (row: CalendarRow) => {
    if (row.date < today) return;
    setNoteOpen(false);
    setEditor({
      id: row.id,
      entryType: row.type,
      values: { id: row.id, date: row.date, endDate: row.endDate ?? row.date, name: row.name, type: row.type, isPaid: row.isPaid,
        workCredit: (row.type === "WORKING_DAY" ? 0 : row.workCredit ?? (row.isPaid ? 1 : 0)) as 0 | 0.5 | 1, note: row.note ?? "" },
    });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editor || saving) return;
    if (!editor.entryType) {
      toast.error("Vui lòng chọn loại ngày nghỉ hoặc ngày làm bù.");
      return;
    }
    const values = { ...editor.values, name: editor.values.name.trim(), note: editor.values.note?.trim() ?? "" };
    if (values.date < today) {
      toast.error("Chỉ được cấu hình ngày hôm nay hoặc tương lai.");
      return;
    }
    if (values.endDate < values.date) {
      toast.error("Ngày kết thúc phải từ ngày bắt đầu trở đi.");
      return;
    }
    setSaving(true);
    try {
      const result = await saveWorkCalendarExceptionAction(values);
      if (result.success) {
        toast.success(result.message);
        setEditor(null);
        setNoteOpen(false);
        await load();
      } else toast.error(result.error);
    } catch {
      toast.error("Không thể lưu ngày ngoại lệ. Vui lòng thử lại.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (row: CalendarRow) => {
    if (row.date < today) return;
    const accepted = await confirm({
      title: "Xóa ngày khỏi lịch làm việc",
      description: `Xóa ${row.name} (${isoToVn(row.date)}–${isoToVn(row.endDate ?? row.date)})? Bảng công sẽ được tính lại theo lịch tuần.`,
      confirmLabel: "Xóa ngày",
      variant: "danger",
    });
    if (!accepted) return;
    const result = await deleteWorkCalendarExceptionAction(row.id);
    if (result.success) { toast.success(result.message); await load(); }
    else toast.error(result.error);
  };

  const renderEditor = (key: string) => {
    if (!editor) return null;
    const values = editor.values;
    return (
      <Fragment key={key}>
        <tr className="bg-brand-50/30 dark:bg-brand-950/10">
          <td className="px-4 py-2">
            <input required maxLength={150} aria-label="Tên ngày" value={values.name} onChange={(event) => updateEditor({ name: event.target.value })} placeholder="Tên ngày nghỉ" className={LINE_INPUT} />
          </td>
          <td className="px-4 py-2">
            <div className="flex items-center gap-1">
              <DateField required value={values.date} min={today} onChange={(date) => updateEditor({ date, ...(values.endDate === values.date ? { endDate: date } : {}) })} className={DATE_FIELD_LINE} />
              <span className="shrink-0 text-xs text-zinc-500">00:00</span>
            </div>
          </td>
          <td className="px-4 py-2">
            <div className="flex items-center gap-1">
              <DateField required value={values.endDate} min={values.date > today ? values.date : today} onChange={(endDate) => updateEditor({ endDate })} className={DATE_FIELD_LINE} />
              <span className="shrink-0 text-xs text-zinc-500">23:59</span>
            </div>
          </td>
          <td className="px-4 py-2 text-zinc-600 dark:text-zinc-300">Lịch làm việc công ty</td>
          <td className="px-4 py-2">
            <select required aria-label="Loại ngày nghỉ" value={editor.entryType} onChange={(event) => {
              const selected = ENTRY_TYPES.find((item) => item.value === event.target.value);
              if (selected) setEditor((current) => {
                if (!current) return null;
                const workCredit = selected.value === "WORKING_DAY" ? 0 : current.values.type === "WORKING_DAY" ? 1 : current.values.workCredit ?? 1;
                return { ...current, entryType: selected.value, values: { ...current.values, type: selected.value, workCredit, isPaid: workCredit > 0 } };
              });
            }} className={LINE_INPUT}>
              <option value="">Chọn loại</option>
              {ENTRY_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </td>
          <td className="px-4 py-2">
            {values.type === "WORKING_DAY" ? <span className="whitespace-nowrap text-xs text-zinc-500">Theo chấm công</span> : (
              <select aria-label="Công ghi nhận mỗi ngày" value={values.workCredit ?? 1} onChange={(event) => {
                const workCredit = Number(event.target.value) as 0 | 0.5 | 1;
                updateEditor({ workCredit, isPaid: workCredit > 0 });
              }} className={LINE_INPUT}>
                <option value={0}>0 công</option><option value={0.5}>0,5 công</option><option value={1}>1 công</option>
              </select>
            )}
          </td>
          <td className="px-4 py-2">
            <div className="flex justify-end gap-2 whitespace-nowrap">
              <button type="button" title="Ghi chú" aria-label="Ghi chú" aria-expanded={noteOpen} onClick={() => setNoteOpen((open) => !open)} className={`inline-flex h-8 w-8 items-center justify-center rounded text-zinc-500 hover:text-brand-600 ${ACTION_FOCUS}`}><FileText className="h-4 w-4" /></button>
              <button type="button" disabled={saving} onClick={() => setEditor(null)} className={`inline-flex h-8 items-center gap-1 rounded px-2 text-xs font-medium hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800 ${ACTION_FOCUS}`}><X className="h-3.5 w-3.5" />Hủy</button>
              <button type="submit" disabled={saving} className={`inline-flex h-8 items-center gap-1 rounded bg-brand-500 px-2.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-50 ${ACTION_FOCUS}`}><Save className="h-3.5 w-3.5" />{saving ? "Đang lưu..." : "Lưu"}</button>
            </div>
          </td>
        </tr>
        {noteOpen && <tr className="bg-brand-50/30 dark:bg-brand-950/10"><td colSpan={7} className="px-4 pb-3"><input maxLength={1000} aria-label="Ghi chú" value={values.note ?? ""} onChange={(event) => updateEditor({ note: event.target.value })} placeholder="Ghi chú nội bộ (không bắt buộc)" className={LINE_INPUT} /></td></tr>}
      </Fragment>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-zinc-900 dark:text-white">
          <CalendarDays className="h-7 w-7 text-brand-500" />Nghỉ lễ
        </h1>
        <div className="flex items-center gap-2">
            <select aria-label="Chọn năm lịch" value={year} disabled={saving} onChange={(event) => { setEditor(null); setLoading(true); setError(null); setYear(Number(event.target.value)); }} className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950">
              {Array.from({ length: 7 }, (_, index) => new Date().getFullYear() - 2 + index).map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            <button type="button" disabled={loading || saving || editor !== null || year < Number(today.slice(0, 4))} onClick={add} className={`inline-flex h-9 items-center gap-1 rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50 ${ACTION_FOCUS}`}>
              <Plus className="h-4 w-4" /> Tạo mới
            </button>
        </div>
      </div>
      <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="overflow-x-auto">
          <form onSubmit={submit} className={editor ? "pb-80" : undefined}>
            <table className="w-full min-w-[1200px] text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs font-semibold text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                <tr><th className="min-w-52 px-4 py-3">Tên ngày</th><th className="w-52 px-4 py-3">Bắt đầu</th><th className="w-52 px-4 py-3">Kết thúc</th><th className="w-44 px-4 py-3">Giờ làm việc</th><th className="w-44 px-4 py-3">Phân loại</th><th className="w-36 px-4 py-3" title="Áp dụng cùng mức công cho mỗi ngày trong khoảng đã chọn">Công/ngày</th><th className="w-48 px-4 py-3 text-right">Thao tác</th></tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {editor?.id === null && renderEditor("new")}
                {!loading && !error && rows.map((row) => editor?.id === row.id ? renderEditor(row.id) : (
                  <tr key={row.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50">
                    <td className="px-4 py-3"><div className="font-medium text-zinc-900 dark:text-white" title={row.note ?? undefined}>{row.name}</div>{row.note && <div className="max-w-52 truncate text-xs text-zinc-500">{row.note}</div>}</td>
                    <td className="px-4 py-3 tabular-nums">{isoToVn(row.date)} 00:00</td>
                    <td className="px-4 py-3 tabular-nums">{isoToVn(row.endDate ?? row.date)} 23:59</td>
                    <td className="px-4 py-3">Lịch làm việc công ty</td>
                    <td className="px-4 py-3">{ENTRY_TYPES.find((item) => item.value === row.type)?.label}</td>
                    <td className="whitespace-nowrap px-4 py-3 tabular-nums">{row.type === "WORKING_DAY" ? <span className="text-xs text-zinc-500">Theo chấm công</span> : `${(row.workCredit ?? (row.isPaid ? 1 : 0)).toLocaleString("vi-VN")} công`}</td>
                    <td className="px-4 py-3">{row.date < today ? (
                      <span className="block text-right text-xs text-zinc-500">Đã khóa</span>
                    ) : <div className="flex justify-end gap-2"><button type="button" disabled={editor !== null || saving} onClick={() => edit(row)} className={`rounded px-2 py-1 text-xs font-medium text-brand-600 hover:bg-brand-50 disabled:opacity-50 dark:hover:bg-brand-950/30 ${ACTION_FOCUS}`}>Sửa</button><button type="button" disabled={editor !== null || saving} onClick={() => void remove(row)} className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:opacity-50 dark:hover:bg-red-950/30"><Trash2 className="h-3.5 w-3.5" />Xóa</button></div>}</td>
                  </tr>
                ))}
                {!loading && !error && rows.length === 0 && editor === null && <tr><td colSpan={7} className="px-4 py-12 text-center text-zinc-500">Chưa có ngày nghỉ hoặc ngày làm bù trong năm này.</td></tr>}
                {loading && <tr><td colSpan={7} className="px-4 py-12 text-center text-zinc-500">Đang tải lịch làm việc...</td></tr>}
                {error && !loading && <tr><td colSpan={7} className="px-4 py-12 text-center text-red-600">{error}</td></tr>}
              </tbody>
            </table>
          </form>
        </div>
        {editor && <p className="border-t border-zinc-200 px-4 py-3 text-xs text-zinc-500 dark:border-zinc-800">Công/ngày áp dụng cho từng ngày trong khoảng đã chọn. Hai ngày có mức công khác nhau cần tạo hai dòng riêng.</p>}
      </div>
    </div>
  );
}
