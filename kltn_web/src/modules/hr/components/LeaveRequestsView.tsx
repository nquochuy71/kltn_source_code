"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CalendarCheck2, CalendarDays, Check, Clock3, FileText, LoaderCircle, Paperclip, Plus } from "lucide-react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/common/StatusBadge";
import { UserProfilePopover } from "@/components/ui/UserProfilePopover";
import { useConfirm } from "@/components/common/ConfirmProvider";
import { homNayIso, isoToVn } from "@/lib/date-vn";
import { formatDateTime } from "@/lib/format";
import type { LeaveRequestListItem } from "../leave-actions";
import type { LeaveApprovalQueue } from "../leave-service";
import { deleteLeaveDraftAction, type WebLeaveDraft } from "../leave-draft-actions";
import { LEAVE_STATUS_FILTERS, LEAVE_STATUS_LABELS, leavePeriodLabel, leaveRequestDetailHref, type WebLeaveStatusFilter } from "../leave-display";
import { leaveActionData, leaveErrorMessage, type LeaveDecisionAction } from "../leave-web-client";
import { useWebLeaveList, useWebLeaveDrafts } from "../leave-web-list";
import { LeaveRequestDialog } from "./LeaveRequestDialog";
import { LeaveListFilters } from "./LeaveListFilters";
import { useLeaveListCache } from "./LeaveListSession";

const button = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50";
const mutedButton = `${button} border border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900`;
const dangerButton = `${button} border border-zinc-200 text-red-600 hover:bg-red-50 dark:border-zinc-700 dark:text-red-400 dark:hover:bg-red-950/30`;
const cell = "px-4 py-3.5 align-top";
const yearOptions = Array.from({ length: 2100 - 2020 + 1 }, (_, index) => 2020 + index);

export function LeaveRequestsView({ reviewing = false, ceoOversight = false }: { reviewing?: boolean; ceoOversight?: boolean }) {
  const router = useRouter();
  const confirm = useConfirm();
  const cache = useLeaveListCache(), scope = ceoOversight ? "ceo-approval" : reviewing ? "approval" : "personal";
  const [queue, setQueue] = useState<LeaveApprovalQueue>(() => cache.getView(scope)?.queue ?? "ALL");
  const [filter, setFilter] = useState<WebLeaveStatusFilter | "DRAFT">(() => cache.getView(scope)?.filter ?? (reviewing && !ceoOversight ? "PENDING" : "ALL"));
  const [search, setSearch] = useState(() => cache.getView(scope)?.search ?? ""), [query, setQuery] = useState(() => cache.getView(scope)?.search.trim() ?? ""), [departmentId, setDepartmentId] = useState(() => cache.getView(scope)?.departmentId ?? "");
  const [year, setYear] = useState(() => cache.getView(scope)?.year ?? Number(homNayIso().slice(0, 4)));
  const rootRef = useRef<HTMLDivElement>(null), tableRef = useRef<HTMLDivElement>(null), restored = useRef(false);
  const savedScroll = useRef({ top: cache.getView(scope)?.scrollTop ?? 0, left: cache.getView(scope)?.scrollLeft ?? 0 });
  const [dialog, setDialog] = useState<{ id: string; action?: LeaveDecisionAction } | null>(null), [deletingId, setDeletingId] = useState<string | null>(null);
  const refresh = cache.invalidate;
  useEffect(() => { const timer = setTimeout(() => setQuery(search.trim()), 300); return () => clearTimeout(timer); }, [search]);
  const list = useWebLeaveList({ reviewing, status: filter === "DRAFT" ? "ALL" : filter, search: query, departmentId, year, queue: ceoOversight ? queue : undefined });
  const drafts = useWebLeaveDrafts(query, !reviewing);
  const personal = list.data?.personal, counts = list.data?.counts;
  const draftCount = drafts.data?.pagination.totalItems ?? personal?.draftCount;
  const showDrafts = !reviewing && (filter === "ALL" || filter === "DRAFT"), showRequests = filter !== "DRAFT";
  const visibleDrafts = showDrafts && drafts.current ? drafts.data?.drafts ?? [] : [];
  const visibleRequests = showRequests && list.current ? list.data?.requests ?? [] : [];
  const loading = showRequests && list.loading || showDrafts && drafts.loading;
  const error = (showRequests ? list.error : "") || (showDrafts ? drafts.error : "");
  const refreshing = loading || list.refreshing || showDrafts && drafts.refreshing;
  useEffect(() => {
    const previous = cache.getView(scope);
    cache.setView(scope, { filter, search, departmentId, year, queue, scrollTop: previous?.scrollTop ?? 0, scrollLeft: previous?.scrollLeft ?? 0 });
  }, [cache, scope, filter, search, departmentId, year, queue]);
  const saveScroll = useCallback(() => {
    const previous = cache.getView(scope);
    if (previous) cache.setView(scope, { ...previous, scrollTop: rootRef.current?.closest("main")?.scrollTop ?? 0, scrollLeft: tableRef.current?.scrollLeft ?? 0 });
  }, [cache, scope]);
  useEffect(() => {
    const main = rootRef.current?.closest("main"), table = tableRef.current;
    main?.addEventListener("scroll", saveScroll, { passive: true });
    table?.addEventListener("scroll", saveScroll, { passive: true });
    return () => { main?.removeEventListener("scroll", saveScroll); table?.removeEventListener("scroll", saveScroll); };
  }, [saveScroll]);
  useLayoutEffect(() => {
    if (loading || restored.current) return;
    const restore = () => {
      const main = rootRef.current?.closest("main");
      if (main) main.scrollTop = savedScroll.current.top;
      if (tableRef.current) tableRef.current.scrollLeft = savedScroll.current.left;
    };
    restore(); restored.current = true;
    const frame = requestAnimationFrame(restore);
    return () => cancelAnimationFrame(frame);
  }, [loading]);
  const mine = ceoOversight && queue === "MINE";
  const approvalCounts = ceoOversight ? counts : list.data?.approvalCounts;
  const approvalStatuses = mine ? LEAVE_STATUS_FILTERS.filter(item => ["ALL", "PENDING", "CANCEL_REQUESTED"].includes(item.value)) : [...LEAVE_STATUS_FILTERS];
  const statusOptions = (reviewing ? approvalStatuses
    : [LEAVE_STATUS_FILTERS[0], { value: "DRAFT" as const, label: "Nháp" }, ...LEAVE_STATUS_FILTERS.slice(1)]).map(item => ({
      ...item, label: item.value === "ALL" ? "Tất cả trạng thái" : item.label,
      count: item.value === "DRAFT" ? draftCount : item.value === "ALL" ? counts ? counts.total + (reviewing ? 0 : draftCount ?? 0) : undefined
        : counts?.[item.value.toLowerCase() as Exclude<keyof NonNullable<typeof counts>, "total">],
    }));
  const openRequest = (id: string, action: LeaveDecisionAction) => setDialog({ id, action });
  const removeDraft = async (draft: WebLeaveDraft) => {
    if (deletingId || !await confirm({ title: "Xóa bản nháp", description: "Bản nháp và các tệp đính kèm sẽ được xóa.", confirmLabel: "Xóa bản nháp", variant: "danger" })) return;
    setDeletingId(draft.id);
    try { const result = await deleteLeaveDraftAction(draft.id); leaveActionData(result); if (result.success) toast.success(result.message); refresh(); }
    catch (cause) { toast.error(leaveErrorMessage(cause)); }
    finally { setDeletingId(null); }
  };

  return <div ref={rootRef} onClickCapture={saveScroll} className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Link href="/hr/nghi-phep/new" className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600 focus-visible:ring-2 focus-visible:ring-brand-500"><Plus className="h-4 w-4" />Tạo mới</Link>
      {reviewing && ceoOversight && (
        <div role="group" aria-label="Phạm vi đơn nghỉ phép" className="flex flex-wrap gap-1 rounded-lg border border-zinc-200 p-1">
          {([["ALL", "Tất cả đơn"], ["MINE", "Chờ tôi duyệt"]] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={queue === value}
              className={queue === value ? `${button} bg-brand-50 text-brand-700` : `${button} text-zinc-600 hover:bg-zinc-50`}
              onClick={() => { if (queue !== value) { setQueue(value); setFilter("ALL"); } }}>
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
    {!reviewing ? <>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm"><label className="flex items-center gap-2">Số dư phép năm<select value={year} aria-label="Năm số dư phép" onChange={event => setYear(Number(event.target.value))} className="h-9 rounded-lg border border-zinc-200 bg-transparent px-3 dark:border-zinc-700">{yearOptions.map(value => <option key={value} value={value}>{value}</option>)}</select></label><Link href="/nghi-phep/cap-phep" className="font-medium text-brand-600 hover:underline">Cấp phép của tôi</Link></div>
      <div className="grid gap-3 sm:grid-cols-3"><Metric label="Có thể đăng ký" value={personal?.balance.available} unit="ngày" icon={CalendarDays} /><Metric label="Đã sử dụng" value={personal?.balance.leaveUsed} unit="ngày" icon={Check} /><Metric label="Đang giữ" value={personal?.balance.pendingDays} unit="ngày" icon={Clock3} /></div>
      {(personal?.typeBalances ?? []).filter(type => type.code !== "ANNUAL").map(type => <p key={type.code} className="text-sm text-zinc-500">{type.label}: khả dụng {type.available.toLocaleString("vi-VN")} ngày · đang giữ {type.pending.toLocaleString("vi-VN")} ngày</p>)}
    </> : <div className="grid gap-3 sm:grid-cols-2"><Metric label="Đang chờ xử lý" value={approvalCounts ? approvalCounts.pending + approvalCounts.cancel_requested : undefined} unit="đơn" icon={Clock3} />
      {!mine && <Metric label="Đã được duyệt" value={approvalCounts?.approved} unit="đơn" icon={CalendarCheck2} />}</div>}

    <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <LeaveListFilters search={search} onSearchChange={setSearch} searchPlaceholder={reviewing ? "Tìm theo tên hoặc mã nhân viên" : "Tìm đơn theo lý do"}
        status={filter} statuses={statusOptions} onStatusChange={value => setFilter(value as typeof filter)}
        department={reviewing ? { value: departmentId, options: list.data?.departments ?? [], onChange: setDepartmentId } : undefined}
        onRefresh={refresh} loading={refreshing} />
      {error && <div role="alert" className="flex items-center justify-between gap-3 border-b border-zinc-200 px-4 py-3 text-sm text-red-600 dark:border-zinc-800"><span>{error}</span><button type="button" onClick={refresh} className="font-semibold underline">Thử lại</button></div>}
      <div ref={tableRef} className="overflow-x-auto" aria-busy={refreshing}>
        <table className="w-full min-w-[1040px] text-left text-sm">
          <thead className="bg-zinc-50 text-xs text-zinc-500 dark:bg-zinc-900"><tr>{reviewing && <th scope="col" className={cell}>Nhân viên</th>}<th scope="col" className={cell}>Loại ngày nghỉ</th><th scope="col" className={cell}>Thời gian</th><th scope="col" className={cell}>Lý do</th><th scope="col" className={cell}>Đính kèm</th><th scope="col" className={cell}>Trạng thái</th><th scope="col" className={cell}>Người duyệt</th><th scope="col" className={`${cell} text-right`}>Thao tác</th></tr></thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {visibleDrafts.map(draft => <tr key={`draft:${draft.id}`} onClick={event => {
              if (!(event.target as HTMLElement).closest("a, button") && !event.ctrlKey && !event.metaKey && !event.shiftKey) router.push(`/hr/nghi-phep/nhap/${encodeURIComponent(draft.id)}`);
            }} className="cursor-pointer hover:bg-brand-50/60 focus-within:bg-brand-50/60 dark:hover:bg-brand-950/30 dark:focus-within:bg-brand-950/30">
              <td className={`${cell} font-medium`}><Link href={`/hr/nghi-phep/nhap/${encodeURIComponent(draft.id)}`} className="hover:text-brand-600 focus-visible:outline-none focus-visible:underline">{personal?.leaveTypes.find(type => type.code === draft.leaveTypeCode)?.label ?? draft.leaveTypeCode ?? "Chưa chọn loại nghỉ"}</Link></td>
              <td className={`${cell} whitespace-nowrap`}><p>{dateRange(draft.startDate, draft.endDate)}</p><p className="mt-1 text-xs text-zinc-500">{leavePeriodLabel(draft.period)}</p></td>
              <td className={`${cell} max-w-64`}><p className="line-clamp-2 break-words text-zinc-600 dark:text-zinc-300" title={draft.reason}>{draft.reason || "Chưa nhập lý do"}</p></td>
              <td className={cell}>{draft.attachments.length ? <Link href={`/hr/nghi-phep/nhap/${encodeURIComponent(draft.id)}`} className="inline-flex items-center gap-1 text-brand-600 hover:underline"><Paperclip className="h-3.5 w-3.5" />{draft.attachments.length} tệp</Link> : "—"}</td>
              <td className={`${cell} whitespace-nowrap`}><StatusBadge colorClass="border-zinc-400 bg-zinc-400 text-white" label="Nháp" /></td><td className={`${cell} text-zinc-400`}>Chưa gửi</td>
              <td className={cell}><div className="flex justify-end gap-1.5"><button type="button" disabled={deletingId !== null} onClick={() => { void removeDraft(draft); }} className={dangerButton}>{deletingId === draft.id ? "Đang xóa…" : "Xóa"}</button></div></td>
            </tr>)}
            {visibleRequests.map(request => <tr key={request.id} onClick={event => {
              if (!(event.target as HTMLElement).closest("a, button") && !event.ctrlKey && !event.metaKey && !event.shiftKey) router.push(leaveRequestDetailHref(request.id, reviewing));
            }} className="cursor-pointer hover:bg-brand-50/60 focus-within:bg-brand-50/60 dark:hover:bg-brand-950/30 dark:focus-within:bg-brand-950/30">
              {reviewing && <td className={cell}><Link href={`/profile/${encodeURIComponent(request.userId)}`} className="font-semibold text-brand-600 hover:underline">{request.userName}</Link><p className="mt-1 text-xs text-zinc-500">{request.userCode} · {request.departmentName}</p></td>}
              <td className={`${cell} font-medium`}><Link href={leaveRequestDetailHref(request.id, reviewing)} className="hover:text-brand-600 focus-visible:outline-none focus-visible:underline">{request.leaveTypeLabel}</Link></td>
              <td className={`${cell} whitespace-nowrap`}><p>{dateRange(request.startDate, request.endDate)}</p><p className="mt-1 text-xs text-zinc-500">{request.totalDays.toLocaleString("vi-VN")} ngày · {leavePeriodLabel(request.period)}</p></td>
              <td className={`${cell} max-w-64`}><p className="line-clamp-2 break-words text-zinc-600 dark:text-zinc-300" title={request.reason}>{request.reason}</p></td>
              <td className={cell}>{request.attachments.length ? <Link href={leaveRequestDetailHref(request.id, reviewing)} className="inline-flex items-center gap-1 text-brand-600 hover:underline"><Paperclip className="h-3.5 w-3.5" />{request.attachments.length} tệp</Link> : "—"}</td>
              <td className={`${cell} whitespace-nowrap`}><StatusBadge colorClass={statusColor(request.status)} label={`${LEAVE_STATUS_LABELS[request.status]}${request.status === "PENDING" && request.approvalMode === "BOTH" ? request.firstApprovedAt ? " · Bước 2" : " · Bước 1" : ""}`} /></td>
              <td className={`${cell} max-w-52`}><LeaveReviewer request={request} />{request.approvedAt && <p className="mt-1 text-xs text-zinc-500">{formatDateTime(request.approvedAt)}</p>}</td>
              <td className={cell}><div className="flex justify-end gap-1.5">
                {reviewing && request.status === "PENDING" && (request.canApprove ?? !ceoOversight) ? <><button type="button" onClick={() => openRequest(request.id, "APPROVED")} className={`${button} bg-brand-500 text-white hover:bg-brand-600`}>Duyệt</button><button type="button" onClick={() => openRequest(request.id, "REJECTED")} className={dangerButton}>Từ chối</button></> : null}
                {reviewing && request.canApproveOnBehalf && <button type="button" onClick={() => openRequest(request.id, "APPROVE_ON_BEHALF")} className={mutedButton}>Duyệt thay</button>}
                {reviewing && request.status === "CANCEL_REQUESTED" && (request.canReviewCancellation ?? !ceoOversight) ? <><button type="button" onClick={() => openRequest(request.id, "APPROVE_CANCEL")} className={`${button} bg-brand-500 text-white hover:bg-brand-600`}>Chấp thuận hủy</button><button type="button" onClick={() => openRequest(request.id, "REJECT_CANCEL")} className={dangerButton}>Từ chối hủy</button></> : null}
                {!reviewing && request.status === "PENDING" && <button type="button" onClick={() => openRequest(request.id, "WITHDRAW")} className={mutedButton}>Rút đơn</button>}
                {!reviewing && (request.status === "APPROVED" || (request.status === "CANCEL_REQUESTED" && personal?.canCancelOwnLeaveDirectly)) && (
                  <button type="button" onClick={() => openRequest(request.id, "REQUEST_CANCEL")} className={mutedButton}>{personal?.canCancelOwnLeaveDirectly ? "Hủy đơn" : "Yêu cầu hủy"}</button>
                )}
              </div></td>
            </tr>)}
            {loading && <tr><td colSpan={reviewing ? 8 : 7} className="p-8 text-center text-sm text-zinc-500"><span className="inline-flex items-center gap-2"><LoaderCircle className="h-4 w-4 animate-spin" />Đang tải danh sách…</span></td></tr>}
            {!loading && !error && !visibleDrafts.length && !visibleRequests.length && <tr><td colSpan={reviewing ? 8 : 7} className="p-10 text-center text-zinc-500"><FileText className="mx-auto mb-2 h-7 w-7 text-zinc-300" />Chưa có đơn phù hợp với bộ lọc.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 px-4 py-3 text-xs text-zinc-500 dark:border-zinc-800">
        <p>{showDrafts && drafts.current && drafts.data ? `${visibleDrafts.length}/${drafts.data.pagination.totalItems} bản nháp${showRequests ? " · " : ""}` : ""}{showRequests && list.current && list.data ? `${visibleRequests.length}/${list.data.pagination.totalItems} đơn đã gửi` : ""}</p>
        <div className="flex gap-2">{showDrafts && drafts.current && drafts.data?.pagination.hasMore && <button type="button" disabled={drafts.moreLoading || drafts.loading} onClick={() => { void drafts.loadMore(); }} className={mutedButton}>{drafts.moreLoading ? "Đang tải…" : "Xem thêm bản nháp"}</button>}{showRequests && list.current && list.data?.pagination.hasMore && <button type="button" disabled={list.moreLoading || list.loading} onClick={() => { void list.loadMore(); }} className={mutedButton}>{list.moreLoading ? "Đang tải…" : "Xem thêm đơn"}</button>}</div>
      </div>
    </div>
    {dialog && <LeaveRequestDialog key={`${dialog.id}:${dialog.action}`} id={dialog.id} action={dialog.action} reviewing={reviewing} onClose={() => setDialog(null)} onChanged={refresh} />}
  </div>;
}

function LeaveReviewer({ request }: { request: LeaveRequestListItem }) {
  const waiting = request.status === "PENDING" || request.status === "CANCEL_REQUESTED";
  const reviewers = (waiting ? [
    { id: request.assignedApproverId, name: request.assignedApproverName },
    { id: request.escalatedApproverId, name: request.escalatedApproverName },
  ] : [{ id: request.approverId, name: request.approverName }]).filter(person => person.name);

  if (!reviewers.length) return <span>{waiting ? "Theo phân quyền" : request.approvalMode === "NO_VALIDATION" ? "Tự ghi nhận" : "—"}</span>;

  return <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
    {reviewers.map((person, index) => <span key={person.id ?? index} className="inline-flex items-center gap-1.5">
      {index > 0 && <span className="text-zinc-500">hoặc</span>}
      {person.id ? <UserProfilePopover assignee={{ id: person.id, name: person.name! }}
        className="rounded-sm text-brand-600 hover:underline focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-brand-400" /> : <span>{person.name}</span>}
    </span>)}
  </div>;
}

function dateRange(start: string | null, end: string | null) {
  if (start && end) return start === end ? isoToVn(start) : `${isoToVn(start)} – ${isoToVn(end)}`;
  return start ? `Từ ${isoToVn(start)}` : end ? `Đến ${isoToVn(end)}` : "Chưa chọn ngày";
}
function statusColor(status: LeaveRequestListItem["status"]) {
  if (status === "APPROVED") return "border-[var(--status-success)] bg-[var(--status-success)] text-white";
  if (status === "REJECTED") return "border-[var(--status-danger)] bg-[var(--status-danger)] text-white";
  if (status === "WITHDRAWN" || status === "CANCELLED") return "border-zinc-400 bg-zinc-400 text-white";
  return "border-[var(--status-reviewing)] bg-[var(--status-reviewing)] text-zinc-950";
}
function Metric({ label, value, unit, icon: Icon }: { label: string; value: number | undefined; unit: string; icon: typeof CalendarDays }) {
  return <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950"><div className="flex items-center justify-between gap-2 text-sm text-zinc-500"><p>{label}</p><Icon className="h-4 w-4 text-brand-500" /></div><p className="mt-2 text-2xl font-semibold tabular-nums">{value?.toLocaleString("vi-VN") ?? "…"}<span className="ml-1.5 text-sm font-normal text-zinc-500">{unit}</span></p></div>;
}
