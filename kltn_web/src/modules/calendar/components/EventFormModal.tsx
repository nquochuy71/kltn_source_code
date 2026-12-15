"use client";

import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { CalendarDays, Save, Trash2, X, MapPin, BellRing, FileText, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { formatDate } from "@/lib/format";
import { DateField } from "@/components/ui/date-field";
import {
  createCalendarEventAction,
  deleteCalendarEventAction,
  getCalendarEventAction,
  updateCalendarEventAction,
} from "../actions";
import type { CalendarEventInput } from "../schema";

type Props = {
  eventId?: string | null;
  defaultDate?: string | null;
  departments: Array<{ id: string; name: string }>;
  canUseDepartment: boolean;
  canUseCompany: boolean;
  onClose: () => void;
  onSaved: () => void;
};

const dialogPanelClass = "fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950";

const pillClass = (selected: boolean) => `rounded-full border px-3 py-1.5 text-xs font-semibold ${selected ? "border-brand-300 bg-brand-50 text-brand-800" : "border-zinc-200 text-zinc-700 hover:bg-zinc-50"}`;

function datePresets() {
  const todayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  const today = new Date(`${todayKey}T00:00:00Z`);
  const after = (days: number) => new Date(today.getTime() + days * 86_400_000).toISOString().slice(0, 10);
  const monthEnd = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  return [
    ["Hôm nay", todayKey], ["Ngày mai", after(1)],
    ["Thứ Hai tới", after(7 - (today.getUTCDay() + 6) % 7)], ["Cuối tháng", monthEnd],
  ] as const;
}

const blank = (date = ""): CalendarEventInput => ({
  title: "",
  note: "",
  startDate: date,
  endDate: null,
  kind: "EVENT",
  location: "",
  scope: "PERSONAL",
  departmentId: null,
  remindDaysBefore: 1,
});

type EventResponse = Awaited<ReturnType<typeof getCalendarEventAction>>;
type EventDetail = Extract<EventResponse, { success: true }>["data"];

const kindLabels = {
  EVENT: "Sự kiện / Cuộc họp",
  REMINDER: "Nhắc hạn",
  TODO: "Đầu việc cần nhớ",
} satisfies Record<EventDetail["kind"], string>;

function EventDetails({ event }: { event: EventDetail }) {
  const scope = event.scope === "DEPARTMENT" ? event.departmentName ?? "Phòng ban" : "Toàn công ty";
  const start = formatDate(event.startDate);
  const date = event.endDate && event.endDate !== event.startDate
    ? `${start} – ${formatDate(event.endDate)}`
    : start;
  const meetingUrl = event.location && /^https?:\/\//i.test(event.location) && URL.canParse(event.location)
    ? new URL(event.location)
    : null;

  return (
    <>
      <div className="border-b border-zinc-200 px-6 py-4">
        <Dialog.Title className="font-bold text-zinc-900">Chi tiết sự kiện</Dialog.Title>
      </div>
      <div className="space-y-5 px-6 py-5">
        <h3 className="break-words text-lg font-semibold text-zinc-900">{event.title}</h3>
        <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
          <div><dt className="text-zinc-500">Thời gian</dt><dd className="mt-1 font-medium">{date}</dd></div>
          <div><dt className="text-zinc-500">Loại sự kiện</dt><dd className="mt-1 font-medium">{kindLabels[event.kind]}</dd></div>
          <div><dt className="text-zinc-500">Phạm vi</dt><dd className="mt-1 font-medium">{scope}</dd></div>
          <div><dt className="text-zinc-500">Người tạo</dt><dd className="mt-1 font-medium">{event.ownerName}</dd></div>
          {event.location && (
            <div className="sm:col-span-2">
              <dt className="text-zinc-500">Địa điểm / Liên kết họp</dt>
              <dd className="mt-1 break-words">
                {meetingUrl
                  ? <a href={meetingUrl.href} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">{event.location}</a>
                  : event.location}
              </dd>
            </div>
          )}
          {event.note && (
            <div className="sm:col-span-2">
              <dt className="text-zinc-500">Nội dung</dt>
              <dd className="mt-1 whitespace-pre-wrap break-words">{event.note}</dd>
            </div>
          )}
        </dl>
      </div>
      <div className="flex justify-end border-t border-zinc-200 px-6 py-4">
        <Dialog.Close className="rounded-lg border border-zinc-200 px-4 py-2 text-sm font-semibold hover:bg-zinc-50">Đóng</Dialog.Close>
      </div>
    </>
  );
}

export function EventFormModal({ eventId, defaultDate, ...props }: Props) {
  const [result, setResult] = useState<EventResponse>();

  useEffect(() => {
    if (!eventId) return;
    let active = true;
    getCalendarEventAction(eventId).then(
      (response) => { if (active) setResult(response); },
      () => { if (active) setResult({ success: false, error: "Không thể tải chi tiết sự kiện." }); },
    );
    return () => { active = false; };
  }, [eventId]);

  const event = result?.success ? result.data : null;

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) props.onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" />
        {!eventId || event?.canEdit ? (
          <EventEditor {...props} initialForm={event
            ? { ...event, endDate: event.endDate === event.startDate ? null : event.endDate }
            : blank(defaultDate ?? "")}
          />
        ) : (
          <Dialog.Content aria-describedby={undefined} className={dialogPanelClass}>
            {event ? <EventDetails event={event} /> : (
              <div className="space-y-4 p-6">
                <Dialog.Title className="font-bold text-zinc-900">Chi tiết sự kiện</Dialog.Title>
                {result?.success === false
                  ? <p role="alert" className="text-sm text-red-700">{result.error}</p>
                  : <p role="status" className="text-sm text-zinc-500">Đang tải sự kiện…</p>}
                <Dialog.Close className="rounded-lg border border-zinc-200 px-4 py-2 text-sm font-semibold hover:bg-zinc-50">Đóng</Dialog.Close>
              </div>
            )}
          </Dialog.Content>
        )}
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function EventEditor({
  initialForm,
  departments,
  canUseDepartment,
  canUseCompany,
  onClose,
  onSaved,
}: Omit<Props, "eventId" | "defaultDate"> & { initialForm: CalendarEventInput }) {
  const [form, setForm] = useState(initialForm);
  const [busy, setBusy] = useState(false);

  const update = <K extends keyof CalendarEventInput>(key: K, value: CalendarEventInput[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.startDate) {
      toast.error("Vui lòng chọn ngày bắt đầu.");
      return;
    }
    if (form.endDate && form.endDate < form.startDate) {
      toast.error("Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.");
      return;
    }
    setBusy(true);
    const payload: CalendarEventInput = {
      ...form,
    };
    const result = form.id
      ? await updateCalendarEventAction(payload)
      : await createCalendarEventAction(payload);
    setBusy(false);
    if (!result.success) {
      toast.error(result.error);
      return;
    }
    toast.success(result.message);
    onSaved();
    onClose();
  };

  const remove = async () => {
    if (!form.id || !confirm("Bạn có chắc chắn muốn xóa sự kiện này?") || busy) return;
    setBusy(true);
    const result = await deleteCalendarEventAction(form.id);
    setBusy(false);
    if (!result.success) {
      toast.error(result.error);
      return;
    }
    toast.success(result.message);
    onSaved();
    onClose();
  };

  return (
    <Dialog.Content aria-describedby={undefined} className={dialogPanelClass} asChild>
      <form onSubmit={submit}>
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50/70 px-6 py-4 dark:border-zinc-800 dark:bg-zinc-900/50">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-brand-500/10 p-2.5 text-brand-600 dark:text-brand-400">
              <CalendarDays className="h-5 w-5" />
            </span>
            <div>
              <Dialog.Title className="font-bold text-zinc-900 dark:text-white text-base">
                {form.id ? "Chỉnh sửa sự kiện / nhắc việc" : "Tạo sự kiện / lịch công tác"}
              </Dialog.Title>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Sự kiện hiển thị theo ngày và nhắc nhở vào bản tin 07:00 sáng
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form Body */}
        <div className="space-y-4 p-6">
          {/* Tiêu đề */}
          <div>
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
              Tiêu đề sự kiện / việc cần nhớ <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={form.title}
              onChange={(e) => update("title", e.target.value)}
              maxLength={200}
              required
              placeholder="VD: Họp giao ban đầu tuần, Nộp tờ khai thuế GTGT..."
              className="w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition-all focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </div>

          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold">Loại sự kiện</legend>
            <div className="flex flex-wrap gap-2">
              {([["EVENT", "Sự kiện / Cuộc họp"], ["REMINDER", "Nhắc hạn"], ["TODO", "Đầu việc cần nhớ"]] as const).map(([value, label]) => (
                <button key={value} type="button" aria-pressed={form.kind === value} onClick={() => update("kind", value)}
                  className={pillClass(form.kind === value)}>{label}</button>
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold">Phạm vi hiển thị</legend>
            <div className="flex flex-wrap gap-2">
              {([["PERSONAL", "Cá nhân", true], ["DEPARTMENT", "Phòng ban", canUseDepartment], ["COMPANY", "Toàn công ty", canUseCompany]] as const)
                .filter(([, , allowed]) => allowed).map(([value, label]) => (
                  <button key={value} type="button" aria-pressed={form.scope === value} onClick={() => update("scope", value)}
                    className={pillClass(form.scope === value)}>{label}</button>
                ))}
            </div>
          </fieldset>

          {/* Phòng ban (khi chọn DEPARTMENT) */}
          {form.scope === "DEPARTMENT" && (
            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                Phòng ban áp dụng <span className="text-red-500">*</span>
              </label>
              <select
                value={form.departmentId ?? ""}
                onChange={(e) => update("departmentId", e.target.value || null)}
                required
                className="w-full rounded-xl border border-brand-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-brand-800 dark:bg-zinc-900 dark:text-zinc-100"
              >
                <option value="">-- Chọn phòng ban --</option>
                {departments.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Thời gian theo Ngày (Không chọn giờ) */}
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/50 p-4 dark:border-zinc-800 dark:bg-zinc-900/30 space-y-2">
            <div className="flex flex-wrap gap-2" aria-label="Chọn nhanh ngày">
              {datePresets().map(([label, date]) => (
                <button key={label} type="button" className={pillClass(form.startDate === date)} onClick={() =>
                  setForm(current => ({ ...current, startDate: date, endDate: current.endDate && current.endDate >= date ? current.endDate : null }))
                }>{label}</button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <span className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Ngày diễn ra / Từ ngày <span className="text-red-500">*</span>
                </span>
                <DateField
                  value={form.startDate}
                  onChange={(value) => update("startDate", value)}
                  placeholder="dd/mm/yyyy"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Đến ngày (Tùy chọn)
                </span>
                <DateField
                  value={form.endDate ?? ""}
                  onChange={(value) => update("endDate", value || null)}
                  placeholder="dd/mm/yyyy"
                />
              </div>
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              💡 Sự kiện hiển thị trọn ngày. Bỏ trống &quot;Đến ngày&quot; nếu diễn ra trong một ngày duy nhất.
            </p>
          </div>

          {/* Địa điểm / Liên kết cuộc họp */}
          <div>
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1 flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-zinc-400" />
              Địa điểm / Đường dẫn họp trực tuyến
            </label>
            <input
              type="text"
              value={form.location ?? ""}
              onChange={(e) => update("location", e.target.value || null)}
              maxLength={500}
              placeholder="VD: Phòng họp A2, Google Meet, Zoom..."
              className="w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none transition-all focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </div>

          {/* Nhắc nhở buổi sáng lúc 07:00 */}
          <div>
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1 flex items-center gap-1.5">
              <BellRing className="h-3.5 w-3.5 text-brand-500" />
              Thời điểm gửi thông báo nhắc việc (Bản tin 07:00 sáng)
            </label>
            <select
              value={form.remindDaysBefore}
              onChange={(e) => update("remindDaysBefore", Number(e.target.value))}
              className="w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
            >
              <option value={0}>⏰ Đúng ngày diễn ra (07:00 sáng)</option>
              <option value={1}>🔔 Trước 1 ngày (07:00 sáng)</option>
              <option value={2}>🔔 Trước 2 ngày (07:00 sáng)</option>
              <option value={3}>🔔 Trước 3 ngày (07:00 sáng)</option>
              <option value={7}>📅 Trước 1 tuần (07:00 sáng)</option>
              <option value={-1}>🔕 Không gửi thông báo nhắc</option>
            </select>
            <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
              Hệ thống sẽ tổng hợp tự động vào Bản tin công việc đầu ngày lúc 07:00 sáng.
            </p>
          </div>

          {/* Ghi chú chi tiết */}
          <div>
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1 flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5 text-zinc-400" />
              Ghi chú / Nội dung chi tiết
            </label>
            <textarea
              rows={3}
              value={form.note ?? ""}
              onChange={(e) => update("note", e.target.value || null)}
              maxLength={5000}
              placeholder="Nhập nội dung trao đổi, chương trình họp, tài liệu cần chuẩn bị..."
              className="w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none transition-all focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 resize-none"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-zinc-200 bg-zinc-50/70 px-6 py-4 dark:border-zinc-800 dark:bg-zinc-900/50">
          <div>
            {form.id && (
              <button
                type="button"
                onClick={remove}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                Xóa sự kiện
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="rounded-xl border border-zinc-200 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 transition-colors"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-brand-700 active:scale-[0.98] disabled:opacity-50 transition-all"
            >
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang lưu...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  {form.id ? "Cập nhật" : "Tạo sự kiện"}
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </Dialog.Content>
  );
}
