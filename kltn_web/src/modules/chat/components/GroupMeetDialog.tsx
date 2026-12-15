"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Check, ExternalLink, FileText, Loader2, Search, Video, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { isGoogleMeetReconnectError, requestJson } from "../client";
import { CHAT_MEETING_MAX_RECIPIENTS } from "../constants";
import type { ChatUserSummary, GroupMeetInvitation } from "../types";
import type { MeetingMinutesTarget } from "./MeetingMinutesDialog";
import { MeetingSummaryOptions, meetingSummaryQuestion } from "./MeetingSummaryPrompt";

const primaryButton = "inline-flex min-h-9 items-center justify-center gap-2 rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50";
const secondaryButton = "inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-brand-200 px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:pointer-events-none disabled:opacity-50";

export function GroupMeetDialog({ onClose, onOpenMinutes }: {
  onClose: () => void;
  onOpenMinutes: (meeting: MeetingMinutesTarget) => void;
}) {
  const [search, setSearch] = useState("");
  const [searchVersion, setSearchVersion] = useState(0);
  const [lookup, setLookup] = useState<{ key: string; users: ChatUserSummary[]; failed?: true } | null>(null);
  const [selected, setSelected] = useState<ChatUserSummary[]>([]);
  const [choosingSummary, setChoosingSummary] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ message: string; reconnect: boolean } | null>(null);
  const [invitation, setInvitation] = useState<GroupMeetInvitation | null>(null);
  const requestId = useRef<string | null>(null);
  const successRef = useRef<HTMLAnchorElement>(null);
  const query = search.trim();
  const lookupKey = JSON.stringify([query, searchVersion]);
  const currentLookup = lookup?.key === lookupKey ? lookup : null;

  useEffect(() => {
    if (query.length === 1 || choosingSummary || invitation) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      try {
        const params = query ? `?${new URLSearchParams({ q: query })}` : "";
        const users = await requestJson<ChatUserSummary[]>(`/api/chat/users${params}`, { signal: controller.signal });
        if (!controller.signal.aborted) setLookup({ key: lookupKey, users });
      } catch {
        if (!controller.signal.aborted) setLookup({ key: lookupKey, users: [], failed: true });
      }
    }, query ? 250 : 0);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [choosingSummary, invitation, lookupKey, query]);

  useEffect(() => {
    if (invitation) successRef.current?.focus();
  }, [invitation]);

  function toggle(user: ChatUserSummary) {
    const exists = selected.some(item => item.id === user.id);
    if (!exists && selected.length >= CHAT_MEETING_MAX_RECIPIENTS) return;
    requestId.current = null;
    setError(null);
    setSelected(exists ? selected.filter(item => item.id !== user.id) : [...selected, user]);
  }

  async function sendInvitations(summarize: boolean) {
    if (!choosingSummary || pending || selected.length === 0) return;
    setPending(true);
    setError(null);
    try {
      requestId.current ??= crypto.randomUUID();
      const result = await requestJson<GroupMeetInvitation>("/api/chat/meetings", {
        method: "POST",
        body: JSON.stringify({ requestId: requestId.current, recipientIds: selected.map(user => user.id) }),
      });
      if (summarize) {
        onOpenMinutes({ inviteId: result.inviteId, meetUrl: result.url });
      } else {
        setInvitation(result);
      }
    } catch (cause) {
      setError({
        message: cause instanceof Error ? cause.message : "Không thể tạo cuộc họp chung.",
        reconnect: isGoogleMeetReconnectError(cause),
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !pending) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-zinc-950/45" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-xl border border-brand-100 bg-white shadow-xl">
          <div className="flex items-start gap-3 border-b border-brand-100 p-4 sm:p-5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
              {invitation ? <Check size={18} aria-hidden="true" /> : <Video size={18} aria-hidden="true" />}
            </span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-base font-semibold text-zinc-950">
                {invitation ? "Đã gửi lời mời họp chung" : choosingSummary ? meetingSummaryQuestion : "Tạo cuộc họp chung"}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-sm text-zinc-600">
                {invitation
                  ? `Đã gửi cùng một đường dẫn Google Meet qua tin nhắn cho ${invitation.recipientCount} người.`
                  : choosingSummary
                    ? `Lời mời Google Meet sẽ được gửi cho ${selected.length} người sau khi bạn chọn.`
                    : "Chọn đồng nghiệp để gửi lời mời Google Meet qua tin nhắn nội bộ."}
              </Dialog.Description>
            </div>
            <Dialog.Close disabled={pending} aria-label="Đóng" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50">
              <X size={17} aria-hidden="true" />
            </Dialog.Close>
          </div>

          {invitation ? (
            <div className="flex flex-wrap justify-end gap-2 p-4 sm:p-5">
              <button type="button" className={secondaryButton} onClick={() => onOpenMinutes({ inviteId: invitation.inviteId, meetUrl: invitation.url })}>
                <FileText size={16} aria-hidden="true" />
                Biên bản
              </button>
              <a ref={successRef} href={invitation.url} target="_blank" rel="noreferrer" className={primaryButton}>
                Tham gia ngay
                <ExternalLink size={15} aria-hidden="true" />
              </a>
            </div>
          ) : choosingSummary ? (
            <div className="space-y-3 p-4 sm:p-5">
              {error && (
                <div role="alert" className="space-y-2 text-sm text-red-700">
                  <p>{error.message}</p>
                  {error.reconnect && <a className={secondaryButton} href="/api/integrations/google/connect?returnTo=%2Fmessages">Kết nối Google</a>}
                </div>
              )}
              <MeetingSummaryOptions pending={pending} onChoose={summarize => void sendInvitations(summarize)}
                onBack={() => { setError(null); setChoosingSummary(false); }} backLabel="Quay lại" />
            </div>
          ) : (
            <form onSubmit={event => {
              event.preventDefault();
              if (selected.length > 0) setChoosingSummary(true);
            }}>
              <div className="space-y-3 p-4 sm:p-5">
                <label className="relative block">
                  <span className="sr-only">Tìm người tham gia</span>
                  <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                  <input type="search" value={search} onChange={event => setSearch(event.target.value)} maxLength={100}
                    disabled={pending} placeholder="Tìm theo tên, email hoặc mã nhân viên"
                    className="h-10 w-full rounded-lg border border-brand-200 bg-white pl-9 pr-3 text-sm text-zinc-950 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20" />
                </label>
                {selected.length > 0 && (
                  <ul aria-label="Người đã chọn" className="max-h-24 space-y-1 overflow-y-auto rounded-lg bg-brand-50 p-2">
                    {selected.map(user => (
                      <li key={user.id} className="flex items-center justify-between gap-2 px-1 text-sm text-brand-800">
                        <span className="min-w-0 truncate">{user.name} <span className="text-xs text-brand-700">· {user.employeeCode || user.email}</span></span>
                        <button type="button" disabled={pending} onClick={() => toggle(user)}
                          aria-label={`Bỏ chọn ${user.name} (${user.employeeCode || user.email})`}
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg hover:bg-brand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                          <X size={14} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="max-h-60 overflow-y-auto rounded-lg border border-brand-100">
                  {query.length === 1 ? (
                    <p className="p-3 text-sm text-zinc-600" role="status">Nhập ít nhất 2 ký tự để tìm nhân viên.</p>
                  ) : currentLookup?.failed ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 p-3">
                      <p className="text-sm text-red-700" role="alert">Không thể tải danh sách nhân viên.</p>
                      <button type="button" className={secondaryButton} onClick={() => setSearchVersion(version => version + 1)}>Tải lại</button>
                    </div>
                  ) : !currentLookup ? (
                    <p className="flex items-center gap-2 p-3 text-sm text-zinc-600" role="status">
                      <Loader2 size={16} className="animate-spin text-brand-600" aria-hidden="true" /> Đang tải nhân viên…
                    </p>
                  ) : currentLookup.users.length === 0 ? (
                    <p className="p-3 text-sm text-zinc-600" role="status">Không tìm thấy nhân viên phù hợp.</p>
                  ) : (
                    <fieldset className="divide-y divide-brand-100">
                      <legend className="sr-only">Chọn người tham gia</legend>
                      {currentLookup.users.map(user => {
                        const checked = selected.some(item => item.id === user.id);
                        const detail = [user.department, user.employeeCode || user.email].filter(Boolean).join(" · ");
                        return (
                          <label key={user.id} className="flex min-h-14 items-center gap-3 px-3 py-2 hover:bg-brand-50 has-[:checked]:bg-brand-50">
                            <input type="checkbox" checked={checked} onChange={() => toggle(user)}
                              disabled={pending || (!checked && selected.length >= CHAT_MEETING_MAX_RECIPIENTS)}
                              className="h-4 w-4 shrink-0 accent-brand-600 focus-visible:ring-2 focus-visible:ring-brand-500" />
                            <span aria-hidden="true"><UserAvatar name={user.name} avatarUrl={user.avatarUrl} className="h-8 w-8 text-xs" /></span>
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium text-zinc-950">{user.name}</span>
                              <span className="block truncate text-xs text-zinc-600">{detail}</span>
                            </span>
                          </label>
                        );
                      })}
                    </fieldset>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-brand-100 p-4 sm:p-5">
                <p className="mr-auto text-sm text-zinc-600" aria-live="polite">
                  {selected.length >= CHAT_MEETING_MAX_RECIPIENTS ? `Đã chọn tối đa ${CHAT_MEETING_MAX_RECIPIENTS} người` : `Đã chọn ${selected.length} người`}
                </p>
                <Dialog.Close disabled={pending} className={secondaryButton}>Hủy</Dialog.Close>
                <button type="submit" disabled={selected.length === 0} className={primaryButton}>Tiếp tục</button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
