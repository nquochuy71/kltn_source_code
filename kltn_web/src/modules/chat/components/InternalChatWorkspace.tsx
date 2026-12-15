"use client";

import {
  type FormEvent,
  type ClipboardEvent,
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertCircle,
  ChevronLeft,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  MessageCircle,
  Paperclip,
  RefreshCw,
  Search,
  Send,
  UserRoundSearch,
  Video,
  X,
} from "lucide-react";
import {
  FaFileCsv,
  FaFileExcel,
  FaFileImage,
  FaFileLines,
  FaFilePdf,
  FaFilePowerpoint,
  FaFileWord,
} from "react-icons/fa6";
import { toast } from "sonner";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { SpeechInputButton } from "@/components/ui/speech-input-button";
import {
  formatBytes,
  MAX_FILES_PER_BATCH,
  validateUploadBatch,
} from "@/lib/storage/constants";
import { cn } from "@/lib/utils";
import {
  CHAT_ATTACHMENT_ACCEPT,
  CHAT_MESSAGE_MAX_LENGTH,
  getChatAttachmentExtension,
  isAllowedChatAttachment,
} from "../constants";
import type {
  ChatAttachmentItem,
  ChatAttachmentPage,
  ChatConversationAttachment,
  ChatConversationSummary,
  ChatMessageItem,
  ChatMessagePage,
  ChatRealtimeEvent,
  ChatUserSummary,
} from "../types";
import { OfficeAttachmentPreview } from "./OfficeAttachmentPreview";
import { AttachmentAiSummary } from "./AttachmentAiSummary";
import { getClipboardImageFiles } from "../clipboard";
import { isGoogleMeetReconnectError, requestDirectMeetInvitation, requestJson } from "../client";
import { useMeetingMinutes } from "./MeetingMinutesProvider";
import { GroupMeetDialog } from "./GroupMeetDialog";
import { MeetingSummaryPrompt } from "./MeetingSummaryPrompt";

type LoadState = "idle" | "loading" | "success" | "error";
type RealtimeState = "connecting" | "connected" | "reconnecting";

function isChatRealtimeEvent(value: unknown): value is ChatRealtimeEvent {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ChatRealtimeEvent>;
  return (
    candidate.type === "message.created" &&
    !!candidate.message &&
    typeof candidate.message.id === "string" &&
    typeof candidate.message.conversationId === "string" &&
    typeof candidate.message.content === "string"
  );
}

function withoutRealtimeDirection(message: ChatMessageItem) {
  const { isMine, ...lastMessage } = message;
  void isMine;
  return lastMessage;
}

function mergeMessages(current: ChatMessageItem[], incoming: ChatMessageItem[]) {
  const messagesById = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) messagesById.set(message.id, message);
  return [...messagesById.values()].sort((first, second) => {
    const byTime = new Date(first.createdAt).getTime() - new Date(second.createdAt).getTime();
    return byTime || first.id.localeCompare(second.id);
  });
}

function participantSubtitle(participant: ChatUserSummary) {
  return participant.position ?? participant.department ?? participant.employeeCode ?? participant.email;
}

function formatConversationTime(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit" }).format(date);
  }
  return new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit" }).format(date);
}

function formatMessageTime(value: string) {
  return new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit" }).format(
    new Date(value),
  );
}

function isGoogleMeetUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "meet.google.com";
  } catch {
    return false;
  }
}

function conversationPreview(message: ChatConversationSummary["lastMessage"]) {
  if (!message) return "Chưa có tin nhắn";
  if (message.type === "MEET_INVITE") return "Lời mời tham gia Google Meet";
  if (!message.content && message.attachments.length > 0) {
    return `Đã gửi ${message.attachments.length} tệp`;
  }
  return message.content;
}

function dayKey(value: string) {
  const date = new Date(value);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function formatDayLabel(value: string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  if (date.toDateString() === today.toDateString()) return "Hôm nay";
  if (date.toDateString() === yesterday.toDateString()) return "Hôm qua";
  return new Intl.DateTimeFormat("vi-VN", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function Avatar({ participant, size = "md" }: { participant: ChatUserSummary; size?: "sm" | "md" }) {
  return (
    <UserAvatar
      name={participant.name}
      avatarUrl={participant.avatarUrl}
      className={cn(
        "border-brand-200 bg-brand-50 font-bold text-brand-700 dark:border-brand-800 dark:bg-brand-950/60 dark:text-brand-300",
        size === "sm" ? "h-9 w-9 text-xs" : "h-11 w-11 text-sm",
      )}
      imageSizes={size === "sm" ? "36px" : "44px"}
    />
  );
}

function MessageAvatar({
  userId,
  name,
  isMine,
  avatarUrl,
}: {
  userId?: string;
  name: string;
  isMine: boolean;
  avatarUrl?: string;
}) {
  const avatar = (
    <UserAvatar
      name={name}
      avatarUrl={avatarUrl}
      className={cn(
        "h-8 w-8 border text-[10px] font-bold",
        isMine
          ? "border-brand-300 bg-brand-100 text-brand-700 dark:border-brand-700 dark:bg-brand-950 dark:text-brand-300"
          : "border-zinc-300 bg-white text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300",
      )}
      imageSizes="32px"
    />
  );

  if (!userId) return avatar;

  return (
    <Link
      href={`/profile/${encodeURIComponent(userId)}`}
      aria-label={`Xem hồ sơ của ${name}`}
      title={`Xem hồ sơ của ${name}`}
      className="shrink-0 rounded-full transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
    >
      {avatar}
    </Link>
  );
}

function AttachmentTypeIcon({ fileName, className }: { fileName: string; className?: string }) {
  const extension = getChatAttachmentExtension(fileName);
  if (["jpg", "jpeg", "png", "gif", "webp"].includes(extension)) {
    return <FaFileImage className={cn(className, "text-purple-600")} aria-hidden="true" />;
  }
  if (extension === "csv") {
    return <FaFileCsv className={cn(className, "text-emerald-600")} aria-hidden="true" />;
  }
  if (["xls", "xlsx"].includes(extension)) {
    return <FaFileExcel className={cn(className, "text-emerald-600")} aria-hidden="true" />;
  }
  if (["ppt", "pptx"].includes(extension)) {
    return <FaFilePowerpoint className={cn(className, "text-orange-600")} aria-hidden="true" />;
  }
  if (extension === "pdf") {
    return <FaFilePdf className={cn(className, "text-red-600")} aria-hidden="true" />;
  }
  if (["doc", "docx"].includes(extension)) {
    return <FaFileWord className={cn(className, "text-blue-600")} aria-hidden="true" />;
  }
  return <FaFileLines className={cn(className, "text-zinc-600")} aria-hidden="true" />;
}

function attachmentFormatLabel(fileName: string) {
  return getChatAttachmentExtension(fileName).toUpperCase() || "TỆP";
}

function attachmentPreviewType(
  attachment: ChatAttachmentItem,
): "image" | "pdf" | "docx" | "spreadsheet" | "unsupported" {
  const extension = getChatAttachmentExtension(attachment.originalName);
  if (attachment.contentType.startsWith("image/")) return "image";
  if (attachment.contentType === "application/pdf" || extension === "pdf") {
    return "pdf";
  }
  if (extension === "docx") return "docx";
  if (["xls", "xlsx", "csv"].includes(extension)) return "spreadsheet";
  return "unsupported";
}

function AttachmentPreviewPane({
  attachment,
  onClose,
}: {
  attachment: ChatAttachmentItem;
  onClose: () => void;
}) {
  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [attachment, onClose]);

  const previewType = attachmentPreviewType(attachment);

  return (
    <aside
      className="flex min-h-0 min-w-0 flex-col border-l border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950"
      aria-labelledby="chat-attachment-preview-title"
    >
        <div className="flex h-16 shrink-0 items-center gap-3 border-b border-zinc-200 px-4 dark:border-zinc-800">
          <AttachmentTypeIcon fileName={attachment.originalName} className="h-5 w-5 shrink-0" />
          <div className="min-w-0 flex-1">
            <h2 id="chat-attachment-preview-title" className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100" title={attachment.originalName}>
              {attachment.originalName}
            </h2>
            <p className="text-[11px] text-zinc-500">
              {attachmentFormatLabel(attachment.originalName)} · {formatBytes(attachment.size)}
            </p>
          </div>
          <a
            href={attachment.downloadUrl}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-300 px-3 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-900"
            title={`Tải xuống ${attachment.originalName}`}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Tải xuống</span>
          </a>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:bg-zinc-900"
            aria-label="Đóng xem trước"
            title="Đóng"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto bg-zinc-100 p-3 dark:bg-zinc-900 md:p-5">
          {previewType === "image" && (
            <div className="flex min-h-full items-center justify-center">
              <Image
                src={attachment.url}
                alt={attachment.originalName}
                width={1600}
                height={1200}
                unoptimized
                className="max-h-full w-auto max-w-full rounded-lg object-contain shadow-sm"
              />
            </div>
          )}
          {previewType === "pdf" && (
            <iframe
              src={attachment.url}
              title={`Xem trước ${attachment.originalName}`}
              className="h-full min-h-[60vh] w-full rounded-lg border border-zinc-300 bg-white dark:border-zinc-700"
            />
          )}
          {(previewType === "docx" || previewType === "spreadsheet") && (
            <OfficeAttachmentPreview
              key={attachment.id}
              url={attachment.url}
              kind={previewType}
            />
          )}
          {previewType === "unsupported" && (
            <div className="flex min-h-full flex-col items-center justify-center px-6 text-center">
              <AttachmentTypeIcon fileName={attachment.originalName} className="h-12 w-12" />
              <p className="mt-4 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Chưa hỗ trợ xem trước định dạng {attachmentFormatLabel(attachment.originalName)}
              </p>
              <p className="mt-1 max-w-md text-xs leading-5 text-zinc-500">
                Trình duyệt không thể hiển thị ổn định tệp này. Bạn vẫn có thể tải xuống để mở bằng ứng dụng phù hợp.
              </p>
              <a
                href={attachment.downloadUrl}
                className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white transition hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Tải tệp xuống
              </a>
            </div>
          )}
      </div>
    </aside>
  );
}

const attachmentDayFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric",
});

function groupAttachmentsByDay(files: ChatConversationAttachment[]) {
  const groups = new Map<string, { key: string; label: string; files: ChatConversationAttachment[] }>();
  for (const file of files) {
    const parts = attachmentDayFormatter.formatToParts(new Date(file.createdAt));
    const day = parts.find(part => part.type === "day")!.value;
    const month = parts.find(part => part.type === "month")!.value;
    const year = parts.find(part => part.type === "year")!.value;
    const key = `${year}-${month}-${day}`;
    const group = groups.get(key) ?? { key, label: `Ngày ${Number(day)} tháng ${Number(month)}, ${year}`, files: [] };
    group.files.push(file); groups.set(key, group);
  }
  return [...groups.values()];
}

function ConversationAttachmentsPanel({ conversationId, refreshKey, onClose, onPreview }: {
  conversationId: string; refreshKey: string; onClose: () => void; onPreview: (file: ChatAttachmentItem) => void;
}) {
  const [reload, setReload] = useState(0);
  const [senderId, setSenderId] = useState("");
  const [snapshot, setSnapshot] = useState<{ key: string; reload: number; senderId: string; data: ChatAttachmentPage } | null>(null);
  const [failure, setFailure] = useState<{ key: string; error: string } | null>(null);
  const [loadingMoreKey, setLoadingMoreKey] = useState<string | null>(null);
  const generation = useRef(0), moreController = useRef<AbortController | null>(null);
  const key = JSON.stringify([conversationId, senderId, refreshKey, reload]);
  const error = failure?.key === key ? failure.error : "";
  const loading = snapshot?.key !== key && !error;
  const currentFilter = snapshot?.senderId === senderId ? snapshot : null;
  const files = currentFilter?.data.items ?? [];
  const groups = groupAttachmentsByDay(files);

  useEffect(() => {
    const controller = new AbortController();
    const currentGeneration = ++generation.current;
    const query = new URLSearchParams({ limit: "30", ...(senderId ? { senderId } : {}) });
    void requestJson<ChatAttachmentPage>(`/api/chat/conversations/${encodeURIComponent(conversationId)}/attachments?${query}`, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      setSnapshot(current => {
        if (!current || current.reload !== reload || current.senderId !== senderId) return { key, reload, senderId, data };
        const merged = new Map(current.data.items.map(file => [file.id, file]));
        const overlaps = data.items.some(file => merged.has(file.id));
        data.items.forEach(file => merged.set(file.id, file));
        const items = [...merged.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
        return { key, reload, senderId, data: { ...data,
          nextCursor: items.length >= data.totalItems ? null : overlaps ? current.data.nextCursor ?? data.nextCursor : data.nextCursor,
          items } };
      });
      setFailure(null);
    }).catch(cause => {
      if (!controller.signal.aborted) setFailure({ key, error: cause instanceof Error ? cause.message : "Không thể tải danh sách tệp." });
    });
    return () => { controller.abort(); moreController.current?.abort(); generation.current = currentGeneration + 1; };
  }, [conversationId, key, reload, senderId]);

  useEffect(() => {
    const closeOnEscape = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  const loadMore = async () => {
    if (snapshot?.key !== key || !snapshot.data.nextCursor || moreController.current && !moreController.current.signal.aborted) return;
    const ticket = generation.current, controller = new AbortController();
    moreController.current = controller; setLoadingMoreKey(key);
    try {
      const query = new URLSearchParams({ limit: "30", cursor: snapshot.data.nextCursor, ...(senderId ? { senderId } : {}) });
      const page = await requestJson<ChatAttachmentPage>(`/api/chat/conversations/${encodeURIComponent(conversationId)}/attachments?${query}`, { signal: controller.signal });
      if (controller.signal.aborted || generation.current !== ticket) return;
      setSnapshot(current => {
        if (current?.key !== key) return current;
        const items = [...new Map([...current.data.items, ...page.items].map(file => [file.id, file])).values()];
        return { ...current, data: { ...page, items, nextCursor: items.length >= page.totalItems ? null : page.nextCursor } };
      });
      setFailure(null);
    } catch (cause) {
      if (!controller.signal.aborted && generation.current === ticket) setFailure({ key, error: cause instanceof Error ? cause.message : "Không thể tải thêm tệp." });
    } finally {
      if (moreController.current === controller) moreController.current = null;
      if (generation.current === ticket) setLoadingMoreKey(null);
    }
  };

  return <aside id="chat-attachments-panel" aria-labelledby="chat-attachments-title" className="absolute inset-0 z-20 flex min-h-0 min-w-0 flex-col border-l border-zinc-200 bg-white md:relative md:inset-auto md:z-auto dark:border-zinc-800 dark:bg-zinc-950">
    <header className="flex h-16 shrink-0 items-center gap-2 border-b border-zinc-200 px-4 dark:border-zinc-800">
      <Paperclip className="h-4 w-4 text-brand-600" aria-hidden="true" />
      <h2 id="chat-attachments-title" className="min-w-0 flex-1 text-sm font-semibold">Tệp đã gửi{currentFilter && <span className="ml-1.5 text-xs font-normal text-zinc-500">({currentFilter.data.totalItems})</span>}</h2>
      <button type="button" disabled={loading} onClick={() => setReload(value => value + 1)} aria-label="Tải lại danh sách tệp" title="Tải lại" className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50 dark:hover:bg-zinc-900"><RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} /></button>
      <button type="button" onClick={onClose} aria-label="Đóng danh sách tệp" title="Đóng" className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:bg-zinc-900"><X className="h-4 w-4" /></button>
    </header>
    <div className="shrink-0 border-b border-zinc-100 px-3 py-2.5 dark:border-zinc-800">
      <select aria-label="Lọc người gửi" value={senderId} onChange={event => setSenderId(event.target.value)} className="h-8 w-full min-w-0 rounded-full border-0 bg-zinc-100 px-3 text-xs text-zinc-700 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:bg-zinc-800 dark:text-zinc-200">
        <option value="">Tất cả người gửi</option>
        {(snapshot?.data.senders ?? []).map(sender => <option key={sender.id} value={sender.id}>{sender.name}</option>)}
      </select>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto p-3">
      {error && <div role="alert" className="mb-3 rounded-lg border border-red-200 p-3 text-xs text-red-600 dark:border-red-900"><p>{error}</p><button type="button" onClick={() => setReload(value => value + 1)} className="mt-2 font-semibold underline">Thử lại</button></div>}
      {loading && !files.length && <p role="status" className="flex items-center justify-center gap-2 py-8 text-sm text-zinc-500"><Loader2 className="h-4 w-4 animate-spin" />Đang tải tệp…</p>}
      {!loading && !error && !files.length && <div className="py-12 text-center text-sm text-zinc-500"><Paperclip className="mx-auto mb-3 h-8 w-8 text-zinc-300" /><p>{senderId ? "Không có tệp của người gửi này." : "Hội thoại chưa có tệp đính kèm."}</p></div>}
      <div className="space-y-4">{groups.map(group => <section key={group.key} aria-label={group.label} className="border-b border-zinc-100 pb-3 last:border-0 dark:border-zinc-800">
        <h3 className="mb-2 px-1 text-xs font-semibold text-zinc-700 dark:text-zinc-200">{group.label}</h3>
        <ul className="space-y-1">{group.files.map(file => <li key={file.id} className="flex items-center rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-900">
          <button type="button" onClick={() => onPreview(file)} title={file.originalName} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-1 py-2 text-left focus-visible:ring-2 focus-visible:ring-brand-500">
            <AttachmentTypeIcon fileName={file.originalName} className="h-8 w-8 shrink-0" />
            <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{file.originalName}</span><span className="mt-1 block text-[11px] text-zinc-500">{formatBytes(file.size)}</span></span>
          </button>
          <a href={file.downloadUrl} aria-label={`Tải xuống ${file.originalName}`} title="Tải xuống" className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 hover:text-brand-600 focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:bg-zinc-900"><Download className="h-4 w-4" /></a>
        </li>)}</ul>
      </section>)}</div>
      {currentFilter?.data.nextCursor && <button type="button" disabled={currentFilter.key !== key || loadingMoreKey === key} onClick={() => { void loadMore(); }} className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-200 px-3 py-2 text-xs font-semibold text-brand-600 focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50 dark:border-zinc-700">{loadingMoreKey === key && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Tải thêm tệp</button>}
    </div>
  </aside>;
}

function InlineState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-48 flex-col items-center justify-center px-6 text-center">
      <div className="mb-3 text-zinc-400">{icon}</div>
      <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">{title}</p>
      <p className="mt-1 max-w-sm text-xs leading-5 text-zinc-500">{description}</p>
      {action}
    </div>
  );
}

function SearchResults({
  results,
  state,
  startingUserId,
  onSelect,
}: {
  results: ChatUserSummary[];
  state: LoadState;
  startingUserId: string | null;
  onSelect: (user: ChatUserSummary) => void;
}) {
  if (state === "loading") {
    return (
      <InlineState
        icon={<Loader2 className="h-5 w-5 animate-spin text-brand-500" aria-hidden="true" />}
        title="Đang tìm nhân viên"
        description="Kết quả sẽ hiển thị theo tên, email hoặc mã nhân viên."
      />
    );
  }
  if (state === "error") {
    return (
      <InlineState
        icon={<AlertCircle className="h-5 w-5 text-red-500" aria-hidden="true" />}
        title="Không thể tìm kiếm"
        description="Vui lòng kiểm tra kết nối hoặc nhập lại từ khóa."
      />
    );
  }
  if (state === "success" && results.length === 0) {
    return (
      <InlineState
        icon={<UserRoundSearch className="h-6 w-6" aria-hidden="true" />}
        title="Không tìm thấy nhân viên"
        description="Thử tìm bằng tên, email hoặc mã nhân viên khác."
      />
    );
  }

  return (
    <div>
      <p className="px-3 py-2 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
        Kết quả tìm kiếm
      </p>
      {results.map((user) => {
        const pending = startingUserId === user.id;
        return (
          <button
            key={user.id}
            type="button"
            disabled={pending}
            onClick={() => onSelect(user)}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-wait disabled:opacity-60 dark:hover:bg-zinc-900"
          >
            <Avatar participant={user} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {user.name}
              </span>
              <span className="mt-0.5 block truncate text-xs text-zinc-500">
                {participantSubtitle(user)}
              </span>
            </span>
            {pending && <Loader2 className="h-4 w-4 animate-spin text-brand-500" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}

function ConversationList({
  conversations,
  selectedId,
  listState,
  searchQuery,
  searchResults,
  searchState,
  startingUserId,
  onSearchChange,
  onSelect,
  onStartConversation,
  onCreateGroupMeet,
  onRetry,
  className,
}: {
  conversations: ChatConversationSummary[];
  selectedId: string | null;
  listState: LoadState;
  searchQuery: string;
  searchResults: ChatUserSummary[];
  searchState: LoadState;
  startingUserId: string | null;
  onSearchChange: (value: string) => void;
  onSelect: (id: string) => void;
  onStartConversation: (user: ChatUserSummary) => void;
  onCreateGroupMeet: () => void;
  onRetry: () => void;
  className?: string;
}) {
  const isSearching = searchQuery.trim().length >= 2;

  return (
    <aside
      className={cn(
        "flex min-h-0 flex-col border-r border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950",
        className,
      )}
    >
      <div className="border-b border-zinc-200 p-4 dark:border-zinc-800">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <MessageCircle className="h-5 w-5 text-brand-600" aria-hidden="true" />
          <h1 className="text-base font-bold text-zinc-950 dark:text-zinc-50">Tin nhắn</h1>
          <button type="button" onClick={onCreateGroupMeet}
            className="ml-auto inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-2.5 text-xs font-semibold text-brand-700 hover:bg-brand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
            <Video size={15} aria-hidden="true" />
            Họp chung
          </button>
        </div>
        <label className="relative block">
          <span className="sr-only">Tìm nhân viên để trò chuyện</span>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Nhập tên nhân viên..."
            className="h-9 w-full rounded-lg border border-zinc-200 bg-zinc-50 pl-9 pr-3 text-sm text-zinc-900 outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2" aria-live="polite">
        {isSearching ? (
          <SearchResults
            results={searchResults}
            state={searchState}
            startingUserId={startingUserId}
            onSelect={onStartConversation}
          />
        ) : listState === "loading" ? (
          <InlineState
            icon={<Loader2 className="h-5 w-5 animate-spin text-brand-500" aria-hidden="true" />}
            title="Đang tải hội thoại"
            description="Danh sách trò chuyện gần đây đang được đồng bộ."
          />
        ) : listState === "error" ? (
          <InlineState
            icon={<AlertCircle className="h-5 w-5 text-red-500" aria-hidden="true" />}
            title="Không tải được hội thoại"
            description="Kiểm tra kết nối và thử tải lại."
            action={
              <button
                type="button"
                onClick={onRetry}
                className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-300 px-3 text-xs font-semibold text-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-zinc-700 dark:text-zinc-300"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Tải lại
              </button>
            }
          />
        ) : conversations.length === 0 ? (
          <InlineState
            icon={<UserRoundSearch className="h-6 w-6" aria-hidden="true" />}
            title="Chưa có hội thoại"
            description="Nhập tên đồng nghiệp ở ô tìm kiếm để bắt đầu trò chuyện."
          />
        ) : (
          conversations.map((conversation) => {
            if (!conversation.participant) return null;
            const selected = conversation.id === selectedId;
            return (
              <button
                key={conversation.id}
                type="button"
                onClick={() => onSelect(conversation.id)}
                aria-pressed={selected}
                className={cn(
                  "flex w-full items-start gap-3 rounded-lg px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                  selected
                    ? "bg-brand-50 dark:bg-brand-950/40"
                    : "hover:bg-zinc-50 dark:hover:bg-zinc-900",
                )}
              >
                <Avatar participant={conversation.participant} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {conversation.participant.name}
                    </span>
                    <span className="ml-auto shrink-0 text-[10px] text-zinc-400">
                      {formatConversationTime(conversation.lastMessageAt)}
                    </span>
                  </span>
                  <span className="mt-1 block truncate text-xs text-zinc-500">
                    {conversationPreview(conversation.lastMessage)}
                  </span>
                </span>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}

function MessageAttachments({
  attachments,
  onPreview,
  canUseAi,
}: {
  attachments: ChatAttachmentItem[];
  onPreview: (attachment: ChatAttachmentItem) => void;
  canUseAi: boolean;
}) {
  if (attachments.length === 0) return null;

  return (
      <div className="mt-1.5 flex flex-col items-start gap-2">
        {attachments.map((attachment) => (
          <AttachmentAiSummary key={attachment.id} attachment={attachment} enabled={canUseAi}>
          <div
            className="flex w-72 max-w-full overflow-hidden rounded-lg border border-zinc-200 bg-white text-left text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
          >
            <button
              type="button"
              onClick={() => onPreview(attachment)}
              className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 transition hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 dark:hover:bg-zinc-900"
              title={`Xem trước ${attachment.originalName}`}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-100 dark:bg-zinc-900">
                <AttachmentTypeIcon fileName={attachment.originalName} className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold" title={attachment.originalName}>
                  {attachment.originalName}
                </span>
                <span className="mt-0.5 block text-[10px] text-zinc-400">
                  {attachmentFormatLabel(attachment.originalName)} · {formatBytes(attachment.size)}
                </span>
              </span>
            </button>
            <a
              href={attachment.downloadUrl}
              className="inline-flex w-10 shrink-0 items-center justify-center border-l border-zinc-200 text-zinc-400 transition hover:bg-zinc-50 hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 dark:border-zinc-800 dark:hover:bg-zinc-900"
              title={`Tải xuống ${attachment.originalName}`}
              aria-label={`Tải xuống ${attachment.originalName}`}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>
          </AttachmentAiSummary>
        ))}
      </div>
  );
}

function MessageBubble({
  message,
  onPreviewAttachment,
  onMeetingMinutes,
  canUseAi,
}: {
  message: ChatMessageItem;
  onPreviewAttachment: (attachment: ChatAttachmentItem) => void;
  onMeetingMinutes: (inviteId: string) => void;
  canUseAi: boolean;
}) {
  const senderName = message.sender?.name ?? (message.isMine ? "Bạn" : "Đồng nghiệp");

  if (message.type === "MEET_INVITE" && isGoogleMeetUrl(message.content)) {
    return (
      <div className={cn("flex items-end gap-2", message.isMine ? "justify-end" : "justify-start")}>
        {!message.isMine && <MessageAvatar userId={message.sender?.id} name={senderName} avatarUrl={message.sender?.avatarUrl} isMine={false} />}
        <div className="max-w-[88%] md:max-w-[70%]">
          <div className="rounded-xl border border-brand-200 bg-white p-3.5 text-left shadow-sm dark:border-brand-800 dark:bg-zinc-950">
            <div className="flex items-start gap-3">
              <Video className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Google Meet</p>
                <p className="mt-1 text-xs leading-5 text-zinc-500">
                  {message.isMine ? "Bạn đã tạo lời mời họp." : `${message.sender?.name ?? "Đồng nghiệp"} mời bạn tham gia cuộc họp.`}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <a
                    href={message.content}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand-500 px-3 text-xs font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
                  >
                    Tham gia ngay
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    onClick={() => onMeetingMinutes(message.id)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-brand-200 px-3 text-xs font-semibold text-brand-700 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" /> Biên bản
                  </button>
                </div>
              </div>
            </div>
          </div>
          <p className={cn("mt-1 px-1 text-[10px] text-zinc-400", message.isMine && "text-right")}>{formatMessageTime(message.createdAt)}</p>
        </div>
        {message.isMine && <MessageAvatar userId={message.sender?.id} name={senderName} avatarUrl={message.sender?.avatarUrl} isMine />}
      </div>
    );
  }

  return (
    <div className={cn("flex items-end gap-2", message.isMine ? "justify-end" : "justify-start")}>
      {!message.isMine && <MessageAvatar userId={message.sender?.id} name={senderName} avatarUrl={message.sender?.avatarUrl} isMine={false} />}
      <div className={cn("max-w-[82%] md:max-w-[68%]", message.isMine && "text-right")}>
        {message.content && (
          <div
            className={cn(
              "inline-block whitespace-pre-wrap break-words rounded-xl px-3.5 py-2.5 text-left text-sm leading-5",
              message.isMine
                ? "rounded-br-sm bg-brand-500 text-white"
                : "rounded-bl-sm border border-zinc-200 bg-white text-zinc-800 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200",
            )}
          >
            {message.content}
          </div>
        )}
        <MessageAttachments attachments={message.attachments} onPreview={onPreviewAttachment} canUseAi={canUseAi} />
        <p className="mt-1 px-1 text-[10px] text-zinc-400">{formatMessageTime(message.createdAt)}</p>
      </div>
      {message.isMine && <MessageAvatar userId={message.sender?.id} name={senderName} avatarUrl={message.sender?.avatarUrl} isMine />}
    </div>
  );
}

function MeetInvitationDialog({
  invitation,
  onClose,
}: {
  invitation: { url: string; senderName: string } | null;
  onClose: () => void;
}) {
  if (!invitation) return null;
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-zinc-950/45 p-4" role="presentation" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="meet-invitation-title"
        className="w-full max-w-sm rounded-xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-800 dark:bg-zinc-950"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <Video className="mt-0.5 h-6 w-6 shrink-0 text-brand-600" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h2 id="meet-invitation-title" className="text-base font-bold text-zinc-950 dark:text-zinc-50">Lời mời Google Meet</h2>
            <p className="mt-1 text-sm leading-5 text-zinc-500">{invitation.senderName} mời bạn tham gia cuộc họp ngay.</p>
          </div>
          <button type="button" onClick={onClose} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:bg-zinc-900" aria-label="Đóng lời mời">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="inline-flex h-9 items-center rounded-lg border border-zinc-300 px-4 text-sm font-semibold text-zinc-700 dark:border-zinc-700 dark:text-zinc-300">Để sau</button>
          <a href={invitation.url} target="_blank" rel="noreferrer" onClick={onClose} className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white">
            Tham gia ngay <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}

export function InternalChatWorkspace({
  initialConversationId = null,
  canUseAi = false,
}: {
  initialConversationId?: string | null;
  canUseAi?: boolean;
}) {
  const [conversations, setConversations] = useState<ChatConversationSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [listState, setListState] = useState<LoadState>("loading");
  const [messageState, setMessageState] = useState<LoadState>("idle");
  const [searchState, setSearchState] = useState<LoadState>("idle");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<ChatUserSummary[]>([]);
  const [startingUserId, setStartingUserId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [listReloadKey, setListReloadKey] = useState(0);
  const [messageReloadKey, setMessageReloadKey] = useState(0);
  const [mobileListOpen, setMobileListOpen] = useState(false);
  const [realtimeState, setRealtimeState] = useState<RealtimeState>("connecting");
  const [isCreatingMeet, setIsCreatingMeet] = useState(false);
  const [meetSummaryOpen, setMeetSummaryOpen] = useState(false);
  const [groupMeetOpen, setGroupMeetOpen] = useState(false);
  const [meetInvitation, setMeetInvitation] = useState<{ url: string; senderName: string } | null>(null);
  const { openMinutes, isDialogOpen: minutesDialogOpen } = useMeetingMinutes();
  const [previewAttachment, setPreviewAttachment] = useState<ChatAttachmentItem | null>(null);
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);
  const messageViewportRef = useRef<HTMLDivElement>(null);
  const scrollToBottomRef = useRef(false);
  const selectedIdRef = useRef<string | null>(selectedId);
  const conversationsRef = useRef<ChatConversationSummary[]>(conversations);
  const announcedMeetIdsRef = useRef(new Set<string>());
  const fileInputRef = useRef<HTMLInputElement>(null);

  const composerRef = useRef<HTMLTextAreaElement>(null);

  const conversation = useMemo(
    () => conversations.find((item) => item.id === selectedId) ?? null,
    [conversations, selectedId],
  );
  const attachmentRefreshKey = messages.reduce((latest, message) => message.attachments.length ? message.id : latest, "");

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const googleStatus = url.searchParams.get("google");
    if (!googleStatus) return;
    if (googleStatus === "connected") toast.success("Đã kết nối tài khoản Google.");
    else if (googleStatus === "cancelled") toast.info("Bạn đã hủy kết nối Google.");
    else if (googleStatus === "missing_permissions") toast.error(
      "Bạn chưa cấp quyền Google Meet. Hãy tích chọn quyền tạo phòng ở bước xác nhận.",
      { duration: 15000, action: { label: "Cấp quyền lại", onClick: () => {
        window.location.assign("/api/integrations/google/connect?returnTo=%2Fmessages");
      } } },
    );
    else toast.error("Không thể kết nối Google. Vui lòng thử lại.");
    url.searchParams.delete("google");
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    async function loadConversations() {
      try {
        const data = await requestJson<ChatConversationSummary[]>("/api/chat/conversations", {
          signal: controller.signal,
        });
        setConversations(data);
        setSelectedId((current) => {
          if (initialConversationId && data.some((item) => item.id === initialConversationId)) {
            return initialConversationId;
          }
          if (current && data.some((item) => item.id === current)) return current;
          return data[0]?.id ?? null;
        });
        setListState("success");
      } catch (error) {
        if (controller.signal.aborted) return;
        setListState("error");
        toast.error(error instanceof Error ? error.message : "Không thể tải danh sách hội thoại.");
      }
    }

    void loadConversations();
    return () => controller.abort();
  }, [initialConversationId, listReloadKey]);

  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();

    async function loadMessages() {
      setMessageState("loading");
      try {
        const page = await requestJson<ChatMessagePage>(
          `/api/chat/conversations/${encodeURIComponent(selectedId as string)}/messages?limit=20`,
          { signal: controller.signal },
        );
        scrollToBottomRef.current = true;
        setMessages(page.items);
        setNextCursor(page.nextCursor);
        setMessageState("success");
      } catch (error) {
        if (controller.signal.aborted) return;
        setMessageState("error");
        toast.error(error instanceof Error ? error.message : "Không thể tải tin nhắn.");
      }
    }

    void loadMessages();
    return () => controller.abort();
  }, [messageReloadKey, selectedId]);

  useEffect(() => {
    const query = searchQuery.trim();
    if (query.length < 2) return;

    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      try {
        const data = await requestJson<ChatUserSummary[]>(
          `/api/chat/users?q=${encodeURIComponent(query)}`,
          { signal: controller.signal },
        );
        setSearchResults(data);
        setSearchState("success");
      } catch (error) {
        if (controller.signal.aborted) return;
        setSearchState("error");
        toast.error(error instanceof Error ? error.message : "Không thể tìm nhân viên.");
      }
    }, 300);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [searchQuery]);

  useEffect(() => {
    let active = true;
    let readyCount = 0;
    const source = new EventSource("/api/chat/stream");

    const refreshConversations = async () => {
      try {
        const data = await requestJson<ChatConversationSummary[]>("/api/chat/conversations");
        if (active) setConversations(data);
      } catch {
        // Danh sách hiện tại vẫn dùng được; lần reconnect kế tiếp sẽ đồng bộ lại.
      }
    };

    const refreshSelectedMessages = async () => {
      const conversationId = selectedIdRef.current;
      if (!conversationId) return;
      try {
        const page = await requestJson<ChatMessagePage>(
          `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages?limit=20`,
        );
        if (!active || selectedIdRef.current !== conversationId) return;
        setMessages((current) => mergeMessages(current, page.items));
        setNextCursor(page.nextCursor);
        setMessageState("success");
      } catch {
        // Không xóa lịch sử đang hiển thị khi đồng bộ nền thất bại.
      }
    };

    source.onopen = () => {
      if (active) setRealtimeState("connected");
    };

    source.addEventListener("ready", () => {
      if (!active) return;
      setRealtimeState("connected");
      readyCount += 1;
      if (readyCount > 1) {
        void refreshConversations();
        void refreshSelectedMessages();
      }
    });

    source.onmessage = (rawEvent) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawEvent.data);
      } catch {
        return;
      }
      if (!isChatRealtimeEvent(parsed)) return;

      const incoming = parsed.message;
      if (
        incoming.type === "MEET_INVITE"
        && !incoming.isMine
        && isGoogleMeetUrl(incoming.content)
        && !announcedMeetIdsRef.current.has(incoming.id)
      ) {
        announcedMeetIdsRef.current.add(incoming.id);
        setMeetInvitation({
          url: incoming.content,
          senderName: incoming.sender?.name ?? "Đồng nghiệp",
        });
      }
      if (incoming.conversationId === selectedIdRef.current) {
        scrollToBottomRef.current = true;
        setMessages((current) => mergeMessages(current, [incoming]));
        setMessageState("success");
      }

      const knownConversation = conversationsRef.current.some(
        (item) => item.id === incoming.conversationId,
      );
      if (!knownConversation) {
        void refreshConversations();
        return;
      }

      setConversations((current) => {
        const target = current.find((item) => item.id === incoming.conversationId);
        if (!target) return current;
        return [
          {
            ...target,
            lastMessage: withoutRealtimeDirection(incoming),
            lastMessageAt: incoming.createdAt,
          },
          ...current.filter((item) => item.id !== incoming.conversationId),
        ];
      });
    };

    source.onerror = () => {
      if (active) setRealtimeState("reconnecting");
    };

    return () => {
      active = false;
      source.close();
    };
  }, []);

  useEffect(() => {
    if (!scrollToBottomRef.current || !messageViewportRef.current) return;
    scrollToBottomRef.current = false;
    messageViewportRef.current.scrollTop = messageViewportRef.current.scrollHeight;
  }, [messages]);

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    setSearchResults([]);
    setSearchState(value.trim().length >= 2 ? "loading" : "idle");
  };

  const selectConversation = (id: string) => {
    setSelectedId(id);
    setPreviewAttachment(null);
    setAttachmentsOpen(false);
    setMessages([]);
    setNextCursor(null);
    setMessageState("loading");
    setSelectedFiles([]);
    if (fileInputRef.current) fileInputRef.current.value = "";
    setMobileListOpen(false);
  };

  const startConversation = async (user: ChatUserSummary) => {
    if (startingUserId) return;
    setStartingUserId(user.id);
    try {
      const created = await requestJson<Omit<ChatConversationSummary, "lastMessage">>(
        "/api/chat/conversations/direct",
        {
          method: "POST",
          body: JSON.stringify({ recipientId: user.id }),
        },
      );
      const summary: ChatConversationSummary = { ...created, lastMessage: null };
      setConversations((current) => [summary, ...current.filter((item) => item.id !== summary.id)]);
      setSearchQuery("");
      setSearchResults([]);
      setSearchState("idle");
      selectConversation(summary.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Không thể mở cuộc hội thoại.");
    } finally {
      setStartingUserId(null);
    }
  };

  const loadOlderMessages = async () => {
    if (!selectedId || !nextCursor || isLoadingOlder) return;
    setIsLoadingOlder(true);
    const viewport = messageViewportRef.current;
    const previousHeight = viewport?.scrollHeight ?? 0;
    try {
      const page = await requestJson<ChatMessagePage>(
        `/api/chat/conversations/${encodeURIComponent(selectedId)}/messages?limit=20&cursor=${encodeURIComponent(nextCursor)}`,
      );
      setMessages((current) => [
        ...page.items.filter((item) => !current.some((existing) => existing.id === item.id)),
        ...current,
      ]);
      setNextCursor(page.nextCursor);
      window.requestAnimationFrame(() => {
        if (viewport) viewport.scrollTop = viewport.scrollHeight - previousHeight;
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Không thể tải tin nhắn cũ hơn.");
    } finally {
      setIsLoadingOlder(false);
    }
  };

  const addSelectedFiles = (incoming: File[]) => {
    if (isSending || incoming.length === 0) return;
    const files = [...selectedFiles, ...incoming];
    const validation = validateUploadBatch(files);
    if (!validation.valid) {
      toast.error(validation.error ?? "Danh sách tệp không hợp lệ.");
      return;
    }
    const unsupported = files.find((file) => !isAllowedChatAttachment(file.name, file.type));
    if (unsupported) {
      toast.error(`Tệp "${unsupported.name}" không thuộc định dạng được hỗ trợ.`);
      return;
    }
    setSelectedFiles(files);
  };

  const removeSelectedFile = (index: number) => {
    setSelectedFiles((current) => current.filter((_, fileIndex) => fileIndex !== index));
  };

  const handleComposerPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const images = getClipboardImageFiles(event.clipboardData);
    if (!images.length) return;
    event.preventDefault();
    addSelectedFiles(images);
  };

  const sendMessage = async (event?: FormEvent) => {
    event?.preventDefault();
    const content = draft.trim();
    if (!selectedId || (!content && selectedFiles.length === 0) || isSending) return;

    setIsSending(true);
    try {
      let body: BodyInit;
      if (selectedFiles.length > 0) {
        const formData = new FormData();
        formData.set("content", content);
        selectedFiles.forEach((file) => formData.append("files", file));
        body = formData;
      } else {
        body = JSON.stringify({ content });
      }
      const message = await requestJson<ChatMessageItem>(
        `/api/chat/conversations/${encodeURIComponent(selectedId)}/messages`,
        {
          method: "POST",
          body,
        },
      );
      scrollToBottomRef.current = true;
      setMessages((current) => mergeMessages(current, [message]));
      setDraft("");
      setSelectedFiles([]);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setConversations((current) => {
        const selected = current.find((item) => item.id === selectedId);
        if (!selected) return current;
        return [
          {
            ...selected,
            lastMessage: withoutRealtimeDirection(message),
            lastMessageAt: message.createdAt,
          },
          ...current.filter((item) => item.id !== selectedId),
        ];
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Không thể gửi tin nhắn.");
    } finally {
      setIsSending(false);
    }
  };

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void sendMessage();
  };

  const createMeet = async (summarize: boolean) => {
    if (!selectedId || !meetSummaryOpen || isCreatingMeet) return;
    setIsCreatingMeet(true);
    try {
      const message = await requestDirectMeetInvitation(selectedId);
      if (selectedIdRef.current === message.conversationId) {
        scrollToBottomRef.current = true;
        setMessages((current) => mergeMessages(current, [message]));
      }
      setConversations((current) => {
        const selected = current.find((item) => item.id === selectedId);
        if (!selected) return current;
        return [
          { ...selected, lastMessage: withoutRealtimeDirection(message), lastMessageAt: message.createdAt },
          ...current.filter((item) => item.id !== selectedId),
        ];
      });
      setMeetSummaryOpen(false);
      if (summarize) openMinutes({ inviteId: message.id, meetUrl: message.content });
      toast.success("Đã tạo và gửi lời mời Google Meet.");
    } catch (error) {
      if (isGoogleMeetReconnectError(error)) {
        window.location.assign("/api/integrations/google/connect?returnTo=%2Fmessages");
        return;
      }
      toast.error(error instanceof Error ? error.message : "Không thể tạo phòng Google Meet.");
    } finally {
      setIsCreatingMeet(false);
    }
  };

  const retryConversationList = () => {
    setListState("loading");
    setListReloadKey((value) => value + 1);
  };

  return (
    <section
      className={cn(
        "relative grid h-[calc(100dvh-10rem)] min-h-[560px] overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950",
        previewAttachment ? "md:grid-cols-2" : attachmentsOpen ? "md:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[280px_minmax(0,1fr)_320px]" : "md:grid-cols-[310px_minmax(0,1fr)]",
      )}
    >
      <ConversationList
        conversations={conversations}
        selectedId={selectedId}
        listState={listState}
        searchQuery={searchQuery}
        searchResults={searchResults}
        searchState={searchState}
        startingUserId={startingUserId}
        onSearchChange={handleSearchChange}
        onSelect={selectConversation}
        onStartConversation={(user) => void startConversation(user)}
        onCreateGroupMeet={() => setGroupMeetOpen(true)}
        onRetry={retryConversationList}
        className={previewAttachment ? "hidden" : attachmentsOpen ? "hidden xl:flex" : "hidden md:flex"}
      />

      {mobileListOpen && (
        <ConversationList
          conversations={conversations}
          selectedId={selectedId}
          listState={listState}
          searchQuery={searchQuery}
          searchResults={searchResults}
          searchState={searchState}
          startingUserId={startingUserId}
          onSearchChange={handleSearchChange}
          onSelect={selectConversation}
          onStartConversation={(user) => void startConversation(user)}
          onCreateGroupMeet={() => setGroupMeetOpen(true)}
          onRetry={retryConversationList}
          className="absolute inset-0 z-20 flex md:hidden"
        />
      )}

      <div className={cn(
        "min-h-0 min-w-0 flex-col bg-zinc-50/70 dark:bg-zinc-900/30",
        previewAttachment ? "hidden md:flex" : "flex",
      )}>
        {conversation?.participant ? (
          <>
            <header className="flex h-16 shrink-0 items-center gap-3 border-b border-zinc-200 bg-white px-4 dark:border-zinc-800 dark:bg-zinc-950">
              <button
                type="button"
                onClick={() => setMobileListOpen(true)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 md:hidden dark:text-zinc-300 dark:hover:bg-zinc-900"
                aria-label="Mở danh sách cuộc trò chuyện"
                title="Danh sách cuộc trò chuyện"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <Link
                href={`/profile/${encodeURIComponent(conversation.participant.id)}`}
                aria-label={`Xem hồ sơ của ${conversation.participant.name}`}
                title={`Xem hồ sơ của ${conversation.participant.name}`}
                className="group flex min-w-0 items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
              >
                <Avatar participant={conversation.participant} size="sm" />
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-bold text-zinc-950 transition-colors group-hover:text-brand-600 dark:text-zinc-50 dark:group-hover:text-brand-400">
                    {conversation.participant.name}
                  </h2>
                  <p className="truncate text-xs text-zinc-500">
                    {participantSubtitle(conversation.participant)}
                  </p>
                </div>
              </Link>
              <span
                className={cn(
                  "ml-auto hidden items-center gap-1.5 text-[10px] font-medium sm:inline-flex",
                  realtimeState === "connected" ? "text-emerald-600" : "text-amber-600",
                )}
                aria-live="polite"
                title={
                  realtimeState === "connected"
                    ? "Đã kết nối cập nhật tin nhắn trực tiếp"
                    : realtimeState === "connecting"
                      ? "Đang kết nối cập nhật trực tiếp"
                      : "Đang tự động kết nối lại"
                }
              >
                <span
                  className={cn(
                    "h-2 w-2 rounded-full",
                    realtimeState === "connected" ? "bg-emerald-500" : "bg-amber-500",
                  )}
                  aria-hidden="true"
                />
                {realtimeState === "connected"
                  ? "Trực tiếp"
                  : realtimeState === "connecting"
                    ? "Đang kết nối"
                    : "Đang kết nối lại"}
              </span>
              <button
                type="button"
                onClick={() => { setPreviewAttachment(null); setAttachmentsOpen(current => !current); }}
                aria-label="Tệp đã gửi trong hội thoại"
                aria-expanded={attachmentsOpen && !previewAttachment}
                aria-controls="chat-attachments-panel"
                title="Tệp đã gửi"
                className={cn("ml-auto inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:ml-0", attachmentsOpen && !previewAttachment ? "border-brand-300 bg-brand-50 text-brand-700 dark:border-brand-800 dark:bg-brand-950 dark:text-brand-300" : "border-zinc-200 text-zinc-500 hover:bg-zinc-50 hover:text-brand-600 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-900")}
              >
                <Paperclip className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={isCreatingMeet}
                onClick={() => setMeetSummaryOpen(true)}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-white text-brand-600 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-brand-400"
                aria-label={`Tạo cuộc họp Google Meet với ${conversation.participant.name}`}
                title="Tạo phòng Google Meet"
              >
                {isCreatingMeet ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <Video className="h-5 w-5" aria-hidden="true" />}
              </button>
            </header>

            <div ref={messageViewportRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-4 md:px-4">
              {messageState === "loading" ? (
                <InlineState
                  icon={<Loader2 className="h-6 w-6 animate-spin text-brand-500" aria-hidden="true" />}
                  title="Đang tải tin nhắn"
                  description="Lịch sử cuộc trò chuyện đang được đồng bộ."
                />
              ) : messageState === "error" ? (
                <InlineState
                  icon={<AlertCircle className="h-6 w-6 text-red-500" aria-hidden="true" />}
                  title="Không tải được tin nhắn"
                  description="Vui lòng kiểm tra kết nối và thử lại."
                  action={
                    <button
                      type="button"
                      onClick={() => setMessageReloadKey((value) => value + 1)}
                      className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-300 px-3 text-xs font-semibold text-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-zinc-700 dark:text-zinc-300"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      Tải lại
                    </button>
                  }
                />
              ) : messages.length === 0 ? (
                <InlineState
                  icon={<MessageCircle className="h-7 w-7" aria-hidden="true" />}
                  title="Bắt đầu cuộc trò chuyện"
                  description={`Gửi tin nhắn đầu tiên cho ${conversation.participant.name}.`}
                />
              ) : (
                <div className="flex w-full min-w-0 flex-col gap-4">
                  {nextCursor && (
                    <button
                      type="button"
                      disabled={isLoadingOlder}
                      onClick={() => void loadOlderMessages()}
                      className="mx-auto inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-wait disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
                    >
                      {isLoadingOlder && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                      Tải tin nhắn cũ hơn
                    </button>
                  )}
                  {messages.map((message, index) => {
                    const showDay = index === 0 || dayKey(messages[index - 1].createdAt) !== dayKey(message.createdAt);
                    return (
                      <div key={message.id} className="contents">
                        {showDay && (
                          <div className="flex items-center gap-3 py-2">
                            <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
                            <span className="text-[11px] font-semibold text-zinc-500">
                              {formatDayLabel(message.createdAt)}
                            </span>
                            <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
                          </div>
                        )}
                        <MessageBubble
                          message={message}
                          onMeetingMinutes={inviteId => openMinutes({ inviteId })}
                          canUseAi={canUseAi}
                          onPreviewAttachment={(attachment) => {
                            setMobileListOpen(false);
                            setPreviewAttachment(attachment);
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <form
              onSubmit={(event) => void sendMessage(event)}
              className="shrink-0 border-t border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950 md:p-4"
            >
              {selectedFiles.length > 0 && (
                <div className="mb-2 flex gap-2 overflow-x-auto pb-1" aria-label="Tệp chuẩn bị gửi">
                  {selectedFiles.map((file, index) => (
                    <div
                      key={`${file.name}-${file.lastModified}-${index}`}
                      className="flex max-w-64 shrink-0 items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-2 dark:border-zinc-700 dark:bg-zinc-900"
                    >
                      <AttachmentTypeIcon fileName={file.name} className="h-4 w-4 shrink-0 text-brand-600" />
                      <span className="min-w-0 flex-1 text-left">
                        <span className="block truncate text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                          {file.name}
                        </span>
                        <span className="block text-[10px] text-zinc-400">{formatBytes(file.size)}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => removeSelectedFile(index)}
                        disabled={isSending}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50 dark:hover:bg-zinc-800"
                        aria-label={`Bỏ tệp ${file.name}`}
                        title="Bỏ tệp"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex w-full items-end gap-2 rounded-lg border border-zinc-200 bg-white p-2 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20 dark:border-zinc-700 dark:bg-zinc-900">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={CHAT_ATTACHMENT_ACCEPT}
                  className="sr-only"
                  onChange={(event) => {
                    addSelectedFiles(Array.from(event.target.files ?? []));
                    event.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isSending || selectedFiles.length >= MAX_FILES_PER_BATCH}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-45 dark:text-zinc-400 dark:hover:text-brand-300"
                  aria-label="Đính kèm ảnh hoặc tài liệu"
                  title="Đính kèm ảnh hoặc tài liệu"
                >
                  <Paperclip className="h-4 w-4" aria-hidden="true" />
                </button>
                <label className="sr-only" htmlFor="chat-message">Nội dung tin nhắn</label>
                <textarea
                  ref={composerRef}
                  id="chat-message"
                  rows={1}
                  value={draft}
                  maxLength={CHAT_MESSAGE_MAX_LENGTH}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={handleComposerKeyDown}
                  onPaste={handleComposerPaste}
                  placeholder={`Nhắn tin cho ${conversation.participant.name}...`}
                  className="max-h-28 min-h-9 min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 dark:text-zinc-100"
                />
                <SpeechInputButton key={selectedId} inputRef={composerRef} onChange={setDraft} scopeKey={selectedId} disabled={isSending} />
                <button
                  type="submit"
                  disabled={(!draft.trim() && selectedFiles.length === 0) || isSending}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-500 text-white transition hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-45"
                  aria-label="Gửi tin nhắn"
                  title="Gửi tin nhắn"
                >
                  {isSending ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              <p className="mt-1.5 px-1 text-[10px] text-zinc-400">
                Enter để gửi · Shift + Enter để xuống dòng · Tối đa {MAX_FILES_PER_BATCH} tệp/lần
              </p>
            </form>
          </>
        ) : (
          <div className="relative flex min-h-0 flex-1 items-center justify-center">
            <button
              type="button"
              onClick={() => setMobileListOpen(true)}
              className="absolute left-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 md:hidden dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
              aria-label="Mở danh sách cuộc trò chuyện"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <InlineState
              icon={<MessageCircle className="h-8 w-8 text-brand-500" aria-hidden="true" />}
              title="Chọn người để trò chuyện"
              description="Tìm tên đồng nghiệp ở cột bên trái và gửi tin nhắn đầu tiên."
            />
          </div>
        )}
      </div>
      {attachmentsOpen && !previewAttachment && selectedId && conversation?.participant && <ConversationAttachmentsPanel
        key={selectedId} conversationId={selectedId} refreshKey={attachmentRefreshKey}
        onClose={() => setAttachmentsOpen(false)} onPreview={file => setPreviewAttachment(file)}
      />}
      {previewAttachment && (
        <AttachmentPreviewPane
          attachment={previewAttachment}
          onClose={() => setPreviewAttachment(null)}
        />
      )}
      {groupMeetOpen && (
        <GroupMeetDialog onClose={() => setGroupMeetOpen(false)} onOpenMinutes={target => {
          setGroupMeetOpen(false);
          openMinutes(target);
        }} />
      )}
      {meetSummaryOpen && (
        <MeetingSummaryPrompt pending={isCreatingMeet} onChoose={summarize => void createMeet(summarize)}
          onBack={() => setMeetSummaryOpen(false)} />
      )}
      <MeetInvitationDialog invitation={groupMeetOpen || meetSummaryOpen || minutesDialogOpen ? null : meetInvitation} onClose={() => setMeetInvitation(null)} />
    </section>
  );
}
