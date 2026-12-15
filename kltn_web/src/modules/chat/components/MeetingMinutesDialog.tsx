"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { ExternalLink, Loader2, Mic, Minus, PencilLine, Square, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ApiRequestError, requestJson } from "../client";
import { startMeetingCapture, supportsMeetingCapture } from "../meeting-capture";
import { MeetingReferences } from "./MeetingReferences";
import { MeetingTasksPanel, type MeetingTaskOpenRequest } from "./MeetingTasksPanel";
import { MeetingMinutesReadView } from "./MeetingMinutesReadView";
import type { MeetingTasksData } from "../meeting-task-schema";
import {
  MEETING_AUDIO_MIME,
  MEETING_MAX_MINUTES,
  MEETING_SECTIONS,
  MEETING_SECTION_MAX_LENGTH,
  type MeetingContent,
  type MeetingMinutesState,
  type MeetingMinutesView,
} from "../meeting-minutes-schema";

const primaryButton = "inline-flex min-h-9 items-center justify-center gap-2 rounded-lg bg-brand-500 px-3 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50";
const secondaryButton = "inline-flex min-h-9 items-center justify-center rounded-lg border border-brand-200 px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-50";
const sections = Object.entries(MEETING_SECTIONS) as [keyof MeetingContent, string][];
const audioHeaders = { "Content-Type": MEETING_AUDIO_MIME, "X-Meeting-Consent": "acknowledged" };

type Phase = "idle" | "preparing" | "recording" | "stopping" | "generating" | "discarding" | "approving";
type PendingRecording = { recordingId: string; parts: Blob[]; nextPart: number };

function errorMessage(error: unknown) {
  if (error instanceof DOMException && ["NotAllowedError", "NotFoundError", "NotReadableError", "AbortError"].includes(error.name)) {
    return "Không lấy được âm thanh. Hãy chia sẻ lại tab Meet và kiểm tra quyền microphone.";
  }
  return error instanceof Error ? error.message : "Không thể xử lý biên bản.";
}

export type MeetingMinutesTarget = { inviteId: string; meetUrl?: string };

export function MeetingMinutesDialog({ inviteId, meetUrl, open, readOnlyRecording, onOpen, onMinimize, onClose, onRecordingLockChange, onMinutesChanged }: MeetingMinutesTarget & {
  open: boolean;
  readOnlyRecording?: boolean;
  onOpen?: () => void;
  onMinimize?: () => void;
  onClose: () => void;
  onRecordingLockChange?: (locked: boolean) => void;
  onMinutesChanged: () => void;
}) {
  const endpoint = `/api/chat/meetings/${encodeURIComponent(inviteId)}/minutes`;
  const session = useRef<AbortController | null>(null);
  const capture = useRef<Awaited<ReturnType<typeof startMeetingCapture>> | null>(null);
  const [meeting, setMeeting] = useState<MeetingMinutesState | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [edited, setEdited] = useState<MeetingContent | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [dialogContainer, setDialogContainer] = useState<HTMLDivElement | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [consent, setConsent] = useState(false);
  const [pendingRecording, setPendingRecording] = useState<PendingRecording | null>(null);
  const [processingStatus, setProcessingStatus] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [creatingTask, setCreatingTask] = useState(false);
  const [referenceVersion, setReferenceVersion] = useState(0);
  const [taskData, setTaskData] = useState<MeetingTasksData | null>(null);
  const [taskOpenRequest, setTaskOpenRequest] = useState<MeetingTaskOpenRequest | null>(null);
  const [recordingStartedAt, setRecordingStartedAt] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const busy = phase !== "idle";
  const recordingLocked = pendingRecording !== null || (busy && phase !== "approving");
  const preventClose = busy || pendingRecording !== null || creatingTask;

  useEffect(() => {
    onRecordingLockChange?.(recordingLocked);
  }, [onRecordingLockChange, recordingLocked]);

  useEffect(() => {
    if (recordingStartedAt === null) return;
    const timer = window.setInterval(() => setElapsedSeconds(Math.floor((Date.now() - recordingStartedAt) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [recordingStartedAt]);

  useEffect(() => {
    const controller = new AbortController();
    session.current = controller;
    void requestJson<MeetingMinutesState>(endpoint, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setMeeting(data);
        setEdited(data.minutes?.content ?? null);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(errorMessage(failure));
      });
    return () => controller.abort();
  }, [endpoint, loadAttempt]);

  useEffect(() => {
    if (!preventClose) return;
    const protectRecording = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", protectRecording);
    return () => window.removeEventListener("beforeunload", protectRecording);
  }, [preventClose]);

  function showMinutes(minutes: MeetingMinutesView) {
    setMeeting({ minutes, canRecord: false });
    setEdited(minutes.content);
  }

  async function generate(recording: PendingRecording, signal: AbortSignal) {
    setPhase("generating");
    setError("");
    const { recordingId, parts } = recording;
    const partCount = parts.length;
    try {
      let minutes: MeetingMinutesView | null = null;
      if (partCount === 1) {
        setProcessingStatus("Đang tóm tắt…");
        minutes = await requestJson<MeetingMinutesView>(endpoint, {
          method: "POST", headers: audioHeaders, body: parts[0], signal,
        });
      }
      for (let partIndex = recording.nextPart; !minutes && partIndex < partCount; partIndex++) {
        setProcessingStatus(`Đang chép lời đoạn ${partIndex + 1}/${partCount}…`);
        const query = new URLSearchParams({ recordingId, partCount: String(partCount), partIndex: String(partIndex) });
        const result = await requestJson<{ minutes: MeetingMinutesView | null }>(`${endpoint}?${query}`, {
          method: "PUT",
          headers: audioHeaders,
          body: parts[partIndex],
          signal,
        });
        if (signal.aborted) return;
        if (result.minutes) {
          minutes = result.minutes;
          break;
        }
        setPendingRecording({ ...recording, nextPart: partIndex + 1 });
      }
      if (!minutes) {
        setProcessingStatus("Đang tổng hợp một bản nháp từ toàn bộ bản chép lời…");
        minutes = await requestJson<MeetingMinutesView>(endpoint, {
          method: "POST", body: JSON.stringify({ recordingId, partCount }), signal,
        });
      }
      if (signal.aborted) return;
      showMinutes(minutes);
      setPendingRecording(null);
      setNotice("");
      onMinutesChanged();
    } catch (failure) {
      if (signal.aborted) return;
      if (failure instanceof ApiRequestError && failure.code === "MEETING_AUDIO_NO_SPEECH") {
        setPendingRecording(null);
        setNotice("");
      }
      if (failure instanceof ApiRequestError && failure.code === "MEETING_PARTS_INCOMPLETE") {
        setPendingRecording({ ...recording, nextPart: 0 });
      }
      setError(errorMessage(failure));
    } finally {
      if (!signal.aborted) setPhase("idle");
    }
  }

  async function beginCapture() {
    const signal = session.current?.signal;
    if (!signal || readOnlyRecording || !consent || busy || pendingRecording) return;
    setError("");
    setNotice("");
    setPhase("preparing");
    try {
      let stopped = false;
      const recorder = await startMeetingCapture(signal, ({ parts, reason, droppedPart }) => {
        stopped = true;
        capture.current = null;
        if (signal.aborted) return;
        setRecordingStartedAt(null);
        if (parts.length === 0) {
          setError("Chưa thu được đoạn ghi âm hợp lệ.");
          setPhase("idle");
          return;
        }
        const recording = { recordingId: crypto.randomUUID(), parts, nextPart: 0 };
        setPendingRecording(recording);
        if (reason === "manual" && !droppedPart) {
          void generate(recording, signal);
          return;
        }
        setPhase("idle");
        if (droppedPart) {
          setNotice("Một đoạn thu âm không hợp lệ. Bạn có thể tạo biên bản từ các đoạn còn lại.");
        } else {
          setNotice(reason === "limit" ? "Đã đến giới hạn ghi âm." : "Tab Meet hoặc microphone đã ngừng chia sẻ.");
        }
      });
      if (signal.aborted || stopped) return;
      capture.current = recorder;
      setElapsedSeconds(0);
      setRecordingStartedAt(Date.now());
      setPhase("recording");
      onRecordingLockChange?.(true);
      onMinimize?.();
    } catch (failure) {
      if (signal.aborted) return;
      setPhase("idle");
      setError(errorMessage(failure));
    }
  }

  function stopRecording() {
    if (!capture.current) return;
    setPhase("stopping");
    capture.current.stop();
  }

  function resumeProcessing() {
    if (pendingRecording && session.current && !busy) void generate(pendingRecording, session.current.signal);
  }

  async function discardRecording() {
    capture.current?.discard();
    capture.current = null;
    setRecordingStartedAt(null);
    setConsent(false);
    setError("");
    setNotice("");
    const signal = session.current?.signal;
    if (pendingRecording && pendingRecording.parts.length > 1 && signal) {
      setPhase("discarding");
      const query = new URLSearchParams({ recordingId: pendingRecording.recordingId });
      try {
        await requestJson(`${endpoint}?${query}`, { method: "DELETE", signal });
      } catch {
        if (!signal.aborted) setError("Máy chủ chưa xác nhận đã dọn các đoạn đã xử lý.");
      }
    }
    if (signal?.aborted) return;
    setPendingRecording(null);
    setPhase("idle");
  }

  async function approve() {
    const signal = session.current?.signal;
    if (!signal || !edited || busy) return;
    setPhase("approving");
    setError("");
    try {
      const minutes = await requestJson<MeetingMinutesView>(endpoint, {
        method: "PATCH", body: JSON.stringify(edited), signal,
      });
      if (!signal.aborted) {
        showMinutes(minutes);
        setEditMode(false);
        onMinutesChanged();
      }
    } catch (failure) {
      if (!signal.aborted) setError(errorMessage(failure));
    } finally {
      if (!signal.aborted) setPhase("idle");
    }
  }

  const minutes = meeting?.minutes;
  const canEdit = minutes?.approvedAt === null;
  const showTasks = minutes?.transcript !== undefined;
  const readyTasks = taskData?.status === "ready" ? taskData : null;
  const status = {
    idle: "",
    preparing: "Đang chờ quyền chia sẻ tab Meet và microphone…",
    recording: "Đang ghi âm tab Meet và microphone.",
    stopping: "Đang kết thúc bản ghi…",
    generating: processingStatus,
    discarding: "Đang hủy bản ghi…",
    approving: "Đang duyệt biên bản…",
  }[phase];

  if (!open) {
    const elapsed = `${Math.floor(elapsedSeconds / 60)}:${String(elapsedSeconds % 60).padStart(2, "0")}`;
    return (
      <aside aria-label="Ghi biên bản Google Meet" className="fixed bottom-4 left-4 z-40 flex w-fit max-w-[calc(100vw-2rem)] flex-wrap items-center gap-2 rounded-xl border border-brand-200 bg-white p-2.5 text-sm shadow-xl md:left-72 md:max-w-md">
        {phase === "recording" ? (
          <div className="inline-flex items-center gap-2 px-1 font-semibold text-zinc-800">
            <span className="size-2 shrink-0 rounded-full bg-red-600" aria-hidden="true" />Đang ghi <span className="tabular-nums text-zinc-500">{elapsed}</span>
          </div>
        ) : (
          <p role="status" className="flex min-w-0 items-center gap-2 px-1 font-medium text-zinc-800">
            {busy && <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />}
            {status || (minutes ? "Biên bản đã sẵn sàng" : error || notice || "Có bản ghi chờ xử lý")}
          </p>
        )}
        {phase === "recording" && <button type="button" className={primaryButton} onClick={stopRecording}><Square size={14} aria-hidden="true" />Dừng và tạo biên bản</button>}
        {!busy && pendingRecording && <button type="button" className={primaryButton} onClick={resumeProcessing}>{error ? "Thử lại" : "Tạo biên bản"}</button>}
        <button type="button" className={secondaryButton} onClick={onOpen}>{minutes ? "Xem biên bản" : "Mở điều khiển"}</button>
        {!preventClose && <button type="button" aria-label="Đóng thanh ghi biên bản" className="rounded-md p-1.5 text-zinc-500 hover:bg-brand-50" onClick={onClose}><X size={16} aria-hidden="true" /></button>}
      </aside>
    );
  }

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open && !preventClose) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-zinc-950/45" />
        <Dialog.Content
          ref={setDialogContainer}
          onEscapeKeyDown={(event) => {
            if (dialogContainer?.querySelector("[data-user-profile-popover]")) event.preventDefault();
          }}
          className={`fixed inset-0 z-50 m-auto flex h-fit max-h-[90dvh] flex-col rounded-xl border border-brand-200 bg-white shadow-xl ${showTasks ? "w-[min(94vw,76rem)]" : "w-[min(92vw,38rem)]"}`}
        >
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-brand-100 px-5 py-4">
            <div>
              <Dialog.Title className="text-lg font-semibold text-zinc-900">Biên bản Google Meet</Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-zinc-500">
                {minutes?.approvedAt ? "Đã duyệt" : minutes ? "Bản nháp · Chỉ người tạo lời mời xem được" : "Biên bản của lời mời họp này"}
              </Dialog.Description>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {canEdit && (
                <button type="button" className={`${secondaryButton} gap-1.5`} disabled={busy} onClick={() => setEditMode(!editMode)}>
                  {!editMode && <PencilLine size={14} aria-hidden="true" />}{editMode ? "Xem bản nháp" : "Chỉnh sửa"}
                </button>
              )}
              {recordingLocked && phase !== "preparing" && onMinimize && (
                <button type="button" aria-label="Thu gọn bộ ghi âm" className="rounded-md p-1.5 text-zinc-600 hover:bg-brand-50" onClick={onMinimize}><Minus size={18} aria-hidden="true" /></button>
              )}
              <Dialog.Close disabled={preventClose} className="rounded-md p-1.5 text-zinc-600 hover:bg-brand-50 disabled:opacity-30" aria-label="Đóng biên bản">
                <X size={18} aria-hidden="true" />
              </Dialog.Close>
            </div>
          </div>

          <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 text-sm text-zinc-700">
            {meetUrl && !minutes && (
              <a href={meetUrl} target="_blank" rel="noreferrer" className={primaryButton}>
                Tham gia Google Meet <ExternalLink size={16} aria-hidden="true" />
              </a>
            )}
            {!meeting && !error && <p role="status">Đang tải biên bản…</p>}
            {!meeting && error && (
              <button type="button" className={secondaryButton} onClick={() => { setError(""); setLoadAttempt(loadAttempt + 1); }}>Tải lại</button>
            )}
            {meeting && !minutes && !meeting.canRecord && (
              <p>{meeting.recordingUnavailableReason ?? "Chưa có biên bản đã duyệt."}</p>
            )}
            {meeting?.canRecord && readOnlyRecording && !minutes && <p>Chưa có biên bản cho lời mời này.</p>}
            {meeting?.canRecord && !readOnlyRecording && !busy && !pendingRecording && (
              <div className="space-y-3">
                <p>
                  Chọn tab Google Meet và bật chia sẻ âm thanh của tab.
                  Microphone được thu riêng, kể cả khi bạn tắt tiếng trong Meet.
                  Bạn có thể ghi tối đa {MEETING_MAX_MINUTES} phút.
                </p>
                {supportsMeetingCapture() ? (
                  <>
                    <label className="flex items-start gap-2">
                      <input type="checkbox" className="mt-1 accent-brand-600" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
                      Tôi đã thông báo và được người tham gia đồng ý thu âm để tạo biên bản AI.
                    </label>
                    <button type="button" className={primaryButton} disabled={!consent} onClick={() => void beginCapture()}>
                      <Mic size={16} aria-hidden="true" /> Bắt đầu ghi biên bản
                    </button>
                  </>
                ) : <p className="font-medium">Mở hệ thống bằng Chrome trên máy tính qua HTTPS để thu âm.</p>}
              </div>
            )}

            {status && <p role="status" className="flex items-center gap-2 font-medium">
              {phase === "recording" ? <Mic size={16} aria-hidden="true" /> : <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              {status}
            </p>}
            {phase === "recording" && (
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primaryButton} onClick={stopRecording}>
                  <Square size={15} aria-hidden="true" /> Dừng và tạo biên bản
                </button>
                <button type="button" className={secondaryButton} onClick={() => void discardRecording()}>Hủy bản ghi</button>
              </div>
            )}
            {notice && !busy && <p role="status">{notice}</p>}
            {pendingRecording && !busy && (
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primaryButton} onClick={resumeProcessing}>{error ? "Thử lại" : "Tạo biên bản"}</button>
                <button type="button" className={secondaryButton} onClick={() => void discardRecording()}>Hủy bản ghi</button>
              </div>
            )}

            {minutes && edited && (
              <div className={showTasks ? "grid items-start gap-5 lg:grid-cols-2" : undefined}>
                <div className="min-w-0 space-y-5">
                  {canEdit && editMode ? (
                    <div className="space-y-4">
                      {sections.map(([key, label]) => (
                        <label key={key} className="block space-y-1">
                          <span className="block font-medium text-zinc-900">{label}</span>
                          <textarea
                            className="w-full rounded-lg border border-zinc-300 px-3 py-2 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                            disabled={busy}
                            maxLength={MEETING_SECTION_MAX_LENGTH}
                            rows={key === "actionItems" ? 6 : 3}
                            value={edited[key]}
                            onChange={(event) => setEdited({ ...edited, [key]: event.target.value })}
                          />
                        </label>
                      ))}
                    </div>
                  ) : (
                    <MeetingMinutesReadView
                      content={canEdit ? edited : minutes.content}
                      actionPeople={minutes.actionPeople} viewerUserId={minutes.viewerUserId ?? readyTasks?.currentUserId}
                      proposals={readyTasks?.proposals}
                      onOpenTask={readyTasks && !creatingTask ? setTaskOpenRequest : undefined}
                      portalContainer={dialogContainer}
                      onNavigate={() => { if (!preventClose) onClose(); }}
                    />
                  )}
                  {minutes.transcript && (
                    <details className="rounded-lg border border-brand-200 p-3">
                      <summary className="cursor-pointer font-semibold text-brand-700">Xem bản chép lời</summary>
                      <p className="mt-2 whitespace-pre-wrap break-words">{minutes.transcript}</p>
                    </details>
                  )}
                  {canEdit && (
                    <button type="button" className={primaryButton} disabled={busy || !Object.values(edited).some((text) => text.trim())} onClick={() => void approve()}>
                      Duyệt và chia sẻ với hội thoại
                    </button>
                  )}
                  <MeetingReferences
                    inviteId={inviteId} isOwner={showTasks} approvedAt={minutes.approvedAt}
                    onLinksChanged={() => setReferenceVersion((value) => value + 1)}
                  />
                </div>
                {showTasks && (
                  <div className="min-w-0 lg:border-l lg:border-brand-100 lg:pl-5">
                    <MeetingTasksPanel
                      inviteId={inviteId} approvedAt={minutes.approvedAt} referenceVersion={referenceVersion}
                      actionPeople={minutes.actionPeople}
                      data={taskData} onDataChange={setTaskData} taskOpenRequest={taskOpenRequest}
                      onBusyChange={setCreatingTask} onTasksChanged={onMinutesChanged}
                    />
                  </div>
                )}
              </div>
            )}
            {error && <p role="alert" className="text-red-700">{error}</p>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
