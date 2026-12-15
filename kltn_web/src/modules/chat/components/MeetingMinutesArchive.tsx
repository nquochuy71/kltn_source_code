"use client";

import Link from "next/link";
import { CalendarDays, FileText, Search, UserRound } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { DateField } from "@/components/ui/date-field";
import { formatDate } from "@/lib/format";
import { requestJson } from "../client";
import type { MeetingMinutesArchivePage } from "../meeting-minutes-archive-schema";
import { useMeetingMinutes } from "./MeetingMinutesProvider";

const blankFilter = { q: "", from: "", to: "", page: 1 };
const button = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-brand-200 px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-50";

export function MeetingMinutesArchive() {
  const id = useId();
  const { openMinutes, archiveRevision } = useMeetingMinutes();
  const [form, setForm] = useState(blankFilter);
  const [filter, setFilter] = useState(blankFilter);
  const [filterError, setFilterError] = useState("");
  const [retry, setRetry] = useState(0);
  const [response, setResponse] = useState<{ key: string; data?: MeetingMinutesArchivePage; error?: string } | null>(null);
  const query = new URLSearchParams({ page: String(filter.page) });
  if (filter.q) query.set("q", filter.q);
  if (filter.from) query.set("from", filter.from);
  if (filter.to) query.set("to", filter.to);
  const endpoint = `/api/chat/meeting-minutes?${query}`;
  const requestKey = `${endpoint}-${archiveRevision}-${retry}`;

  useEffect(() => {
    const controller = new AbortController();
    void requestJson<MeetingMinutesArchivePage>(endpoint, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setResponse({ key: requestKey, data });
    }).catch(error => {
      if (!controller.signal.aborted) setResponse({ key: requestKey, error: error instanceof Error ? error.message : "Không thể tải danh sách biên bản." });
    });
    return () => controller.abort();
  }, [endpoint, requestKey]);

  const current = response?.key === requestKey ? response : null;
  const filtered = Boolean(filter.q || filter.from || filter.to);

  return (
    <section className="space-y-4 rounded-xl border border-brand-200 bg-white p-4 md:p-5" aria-labelledby={`${id}-title`}>
      <h1 id={`${id}-title`} className="flex items-center gap-2 text-lg font-semibold text-zinc-900"><FileText size={19} className="text-brand-700" aria-hidden="true" />Biên bản cuộc họp</h1>
      <form className="grid items-end gap-3 lg:grid-cols-[minmax(12rem,1fr)_minmax(9rem,11rem)_minmax(9rem,11rem)_auto]" onSubmit={event => {
        event.preventDefault();
        if (form.from && form.to && form.from > form.to) {
          setFilterError("Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.");
          return;
        }
        setFilterError("");
        setFilter({ ...form, q: form.q.trim(), page: 1 });
      }}>
        <div>
          <input id={`${id}-q`} type="search" maxLength={160} value={form.q} onChange={event => setForm({ ...form, q: event.target.value })} placeholder="Tiêu đề, nội dung hoặc người tổ chức" className="h-9 w-full rounded-lg border border-zinc-200 px-3 text-sm outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500" />
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-from`} className="mb-1.5 block text-xs font-semibold text-zinc-700">Từ ngày</label>
          <DateField id={`${id}-from`} value={form.from} onChange={from => setForm({ ...form, from })} />
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-to`} className="mb-1.5 block text-xs font-semibold text-zinc-700">Đến ngày</label>
          <DateField id={`${id}-to`} value={form.to} onChange={to => setForm({ ...form, to })} />
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-3 text-sm font-semibold text-white hover:bg-brand-700"><Search size={15} aria-hidden="true" /></button>
          {(filtered || form.q || form.from || form.to) && <button type="button" className={button} onClick={() => { setForm(blankFilter); setFilter(blankFilter); setFilterError(""); }}>Xóa bộ lọc</button>}
        </div>
      </form>
      {filterError && <p role="alert" className="text-sm text-red-700">{filterError}</p>}
      {!current && <p role="status" className="py-4 text-sm text-zinc-500">Đang tải biên bản…</p>}
      {current?.error && <div className="space-y-2"><p role="alert" className="text-sm text-red-700">{current.error}</p><button type="button" className={button} onClick={() => setRetry(value => value + 1)}>Tải lại</button></div>}
      {current?.data && (
        <>
          {current.data.items.length === 0 ? (
            <p className="rounded-xl border border-dashed border-brand-200 py-6 text-center text-sm text-zinc-500">{filtered ? "Không tìm thấy biên bản phù hợp." : "Chưa có biên bản trong các hội thoại của bạn."}</p>
          ) : (
            <ul className="divide-y divide-brand-100 rounded-xl border border-brand-200">
              {current.data.items.map(item => (
                <li key={item.inviteId} className="grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
                  <div className="min-w-0 space-y-1.5">
                    <button type="button" onClick={() => openMinutes({ inviteId: item.inviteId })} className="block break-words text-left text-sm font-semibold text-brand-900 hover:underline focus-visible:outline-2 focus-visible:outline-brand-500">{item.title}</button>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-600">
                      <span className="inline-flex items-center gap-1.5"><CalendarDays size={14} aria-hidden="true" />{formatDate(item.invitedAt)}</span>
                      {item.organizer && <span className="inline-flex items-center gap-1.5"><UserRound size={14} aria-hidden="true" />{item.organizer}</span>}
                      {item.taskProgress && <span title="Bản việc trong phạm vi bạn được xem" className="font-medium text-brand-700">{item.taskProgress.completed}/{item.taskProgress.total} bản việc hoàn thành</span>}
                    </div>
                    {item.invitedPeople.length > 0 && <p className="text-xs text-zinc-500">Người được mời · {item.invitedPeople.join(", ")}</p>}
                  </div>
                  <Link href={`/messages?conversation=${encodeURIComponent(item.conversationId)}`} className={`${button} w-fit`}>Về hội thoại</Link>
                </li>
              ))}
            </ul>
          )}
          {(filter.page > 1 || current.data.hasMore) && (
            <nav aria-label="Trang danh sách biên bản" className="flex items-center justify-end gap-2 text-sm">
              <button type="button" className={button} disabled={filter.page === 1} onClick={() => setFilter(value => ({ ...value, page: value.page - 1 }))}>Trang trước</button>
              <span className="tabular-nums text-zinc-600">{filter.page}</span>
              <button type="button" className={button} disabled={!current.data.hasMore} onClick={() => setFilter(value => ({ ...value, page: value.page + 1 }))}>Trang sau</button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
