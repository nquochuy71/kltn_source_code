"use client";

import {
  type FormEvent,
  type ClipboardEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Download,
  ExternalLink,
  FileText,
  ImageIcon,
  Loader2,
  Minus,
  Paperclip,
  Phone,
  Send,
  Smile,
  Video,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { SpeechInputButton } from "@/components/ui/speech-input-button";
import { AttachmentAiSummary } from "./AttachmentAiSummary";
import { useMeetingMinutes } from "./MeetingMinutesProvider";
import { MeetingSummaryPrompt } from "./MeetingSummaryPrompt";
import { isGoogleMeetReconnectError, requestDirectMeetInvitation } from "../client";
import {
  formatBytes,
  MAX_FILES_PER_BATCH,
  validateUploadBatch,
} from "@/lib/storage/constants";
import { cn } from "@/lib/utils";
import {
  CHAT_ATTACHMENT_ACCEPT,
  CHAT_MESSAGE_MAX_LENGTH,
  isAllowedChatAttachment,
} from "../constants";
import { getClipboardImageFiles } from "../clipboard";
import type {
  ChatAttachmentItem,
  ChatMessageItem,
  ChatMessagePage,
  ChatRealtimeEvent,
} from "../types";

export type OpenMiniChatDetail = {
  recipientId: string;
  recipientName: string;
  recipientAvatar?: string | null;
  conversationId?: string | null;
};

export function openMiniChat(detail: OpenMiniChatDetail) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("open-mini-chat", { detail }));
  }
}

function isGoogleMeetUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "meet.google.com";
  } catch {
    return false;
  }
}

function formatMessageTime(value: string) {
  return new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit" }).format(
    new Date(value),
  );
}

const QUICK_EMOJIS = ["👍", "❤️", "😊", "👏", "🎉", "🚀", "🙏", "🤝", "💼", "📊"];

export function FloatingChatWidget({ canUseAi = false }: { canUseAi?: boolean }) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [recipient, setRecipient] = useState<{
    id: string;
    name: string;
    avatarUrl?: string | null;
  } | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isCalling, setIsCalling] = useState(false);
  const [meetSummaryOpen, setMeetSummaryOpen] = useState(false);
  const { openMinutes } = useMeetingMinutes();
  const [content, setContent] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Tải danh sách tin nhắn khi có conversationId
  const loadMessages = useCallback(async (convId: string) => {
    setIsLoadingMessages(true);
    try {
      const res = await fetch(`/api/chat/conversations/${encodeURIComponent(convId)}/messages?limit=40`);
      const payload = (await res.json()) as {
        success?: boolean;
        data?: ChatMessagePage;
      };
      if (res.ok && payload.success && payload.data?.items) {
        setMessages(payload.data.items);
      }
    } catch {
      // Bỏ qua lỗi ngầm
    } finally {
      setIsLoadingMessages(false);
    }
  }, []);

  // Lắng nghe sự kiện mở chat từ bất kỳ đâu (ví dụ nút Gửi tin trong UserProfilePopover)
  useEffect(() => {
    const handleOpen = async (event: Event) => {
      const customEvent = event as CustomEvent<OpenMiniChatDetail>;
      const detail = customEvent.detail;
      if (!detail?.recipientId) return;

      setRecipient({
        id: detail.recipientId,
        name: detail.recipientName,
        avatarUrl: detail.recipientAvatar,
      });
      setIsOpen(true);
      setIsMinimized(false);
      setContent("");
      setSelectedFiles([]);

      // Nếu đã có conversationId thì dùng luôn, chưa có thì gọi API lấy hoặc tạo mới
      if (detail.conversationId) {
        setConversationId(detail.conversationId);
        void loadMessages(detail.conversationId);
      } else {
        try {
          setIsLoadingMessages(true);
          const response = await fetch("/api/chat/conversations/direct", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ recipientId: detail.recipientId }),
          });
          const payload = (await response.json()) as {
            success?: boolean;
            data?: { id?: string };
            message?: string;
          };
          if (response.ok && payload.success && payload.data?.id) {
            setConversationId(payload.data.id);
            void loadMessages(payload.data.id);
          } else {
            toast.error(payload.message || "Không thể khởi tạo hội thoại.");
          }
        } catch {
          toast.error("Lỗi kết nối khi khởi tạo hội thoại.");
        } finally {
          setIsLoadingMessages(false);
        }
      }
    };

    window.addEventListener("open-mini-chat", handleOpen);
    return () => window.removeEventListener("open-mini-chat", handleOpen);
  }, [loadMessages]);

  // Đăng ký SSE Realtime để nhận tin nhắn mới
  useEffect(() => {
    if (!isOpen || !conversationId) return;

    const source = new EventSource("/api/chat/stream");
    source.onmessage = (rawEvent) => {
      try {
        const payload = JSON.parse(rawEvent.data) as ChatRealtimeEvent;
        if (
          payload.type === "message.created" &&
          payload.message?.conversationId === conversationId
        ) {
          setMessages((prev) => {
            if (prev.some((m) => m.id === payload.message.id)) return prev;
            return [...prev, payload.message];
          });
        }
      } catch {
        // Bỏ qua lỗi parse SSE
      }
    };

    return () => source.close();
  }, [isOpen, conversationId]);

  // Cuộn xuống tin nhắn mới nhất
  useEffect(() => {
    if (isOpen && !isMinimized && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isOpen, isMinimized]);

  // Xử lý gửi tin nhắn
  const handleSendMessage = async (e?: FormEvent) => {
    e?.preventDefault();
    const trimmed = content.trim();
    if ((!trimmed && selectedFiles.length === 0) || !conversationId || isSending) return;

    setIsSending(true);
    try {
      let res: Response;
      if (selectedFiles.length > 0) {
        const formData = new FormData();
        formData.append("content", trimmed);
        for (const file of selectedFiles) {
          formData.append("files", file);
        }
        res = await fetch(`/api/chat/conversations/${encodeURIComponent(conversationId)}/messages`, {
          method: "POST",
          body: formData,
        });
      } else {
        res = await fetch(`/api/chat/conversations/${encodeURIComponent(conversationId)}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: trimmed }),
        });
      }

      const payload = (await res.json()) as {
        success?: boolean;
        data?: ChatMessageItem;
        message?: string;
      };

      if (!res.ok || !payload.success || !payload.data) {
        throw new Error(payload.message || "Không thể gửi tin nhắn.");
      }

      const sentMsg = payload.data;
      setMessages((prev) => {
        if (prev.some((m) => m.id === sentMsg.id)) return prev;
        return [...prev, sentMsg];
      });
      setContent("");
      setSelectedFiles([]);
      setShowEmojiPicker(false);
      textareaRef.current?.focus();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể gửi tin nhắn.");
    } finally {
      setIsSending(false);
    }
  };

  const handleCall = async (summarize: boolean) => {
    if (!conversationId || !meetSummaryOpen || isCalling) return;
    setIsCalling(true);
    try {
      const message = await requestDirectMeetInvitation(conversationId);
      setMessages(previous => previous.some(item => item.id === message.id) ? previous : [...previous, message]);
      setMeetSummaryOpen(false);
      if (summarize) {
        openMinutes({ inviteId: message.id, meetUrl: message.content });
      } else if (isGoogleMeetUrl(message.content)) {
        window.open(message.content, "_blank", "noopener,noreferrer");
      }
      toast.success("Đã tạo và gửi lời mời Google Meet.");
    } catch (err) {
      if (isGoogleMeetReconnectError(err)) {
        window.location.assign("/api/integrations/google/connect?returnTo=%2Fmessages");
        return;
      }
      toast.error(err instanceof Error ? err.message : "Lỗi khi gọi.");
    } finally {
      setIsCalling(false);
    }
  };

  const addSelectedFiles = (incoming: File[]) => {
    if (isSending || incoming.length === 0) return;
    const files = [...selectedFiles, ...incoming];
    const validation = validateUploadBatch(files);
    if (!validation.valid) {
      toast.error(validation.error || "Tệp đính kèm không hợp lệ.");
      return;
    }

    const unsupported = files.find(file => !isAllowedChatAttachment(file.name, file.type));
    if (unsupported) {
      toast.error(`Tệp "${unsupported.name}" không thuộc định dạng được hỗ trợ.`);
      return;
    }
    setSelectedFiles(files);
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    addSelectedFiles(Array.from(event.target.files ?? []));
    event.target.value = "";
  };

  const handleComposerPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const images = getClipboardImageFiles(event.clipboardData);
    if (!images.length) return;
    event.preventDefault();
    addSelectedFiles(images);
  };

  const removeFile = (index: number) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSendMessage();
    }
  };

  if (!isOpen || !recipient) return null;

  // Trạng thái thu nhỏ Odoo-style tab ở góc dưới
  if (isMinimized) {
    return (
      <div className="fixed bottom-4 right-4 sm:right-24 z-50 flex items-center gap-2 rounded-t-lg sm:rounded-lg border border-zinc-300 bg-white px-3.5 py-2 shadow-xl dark:border-zinc-700 dark:bg-zinc-900 animate-in fade-in slide-in-from-bottom-2">
        <button
          type="button"
          onClick={() => setIsMinimized(false)}
          className="flex items-center gap-2 text-left focus:outline-none"
        >
          <div className="relative">
            <UserAvatar
              name={recipient.name}
              avatarUrl={recipient.avatarUrl ?? null}
              className="h-7 w-7 text-[10px]"
              imageSizes="28px"
            />
            <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-500 dark:border-zinc-900" />
          </div>
          <span className="max-w-[130px] truncate text-xs font-bold text-zinc-900 dark:text-zinc-100">
            {recipient.name}
          </span>
        </button>

        <div className="ml-1 flex items-center border-l border-zinc-200 pl-1.5 dark:border-zinc-700">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsOpen(false);
            }}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-red-600 dark:text-zinc-500 dark:hover:bg-zinc-800 cursor-pointer"
            title="Đóng"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }

  // Cửa sổ chat nổi hoàn chỉnh (Ảnh 3 Odoo style)
  return (
    <div
      role="dialog"
      aria-label={`Trò chuyện với ${recipient.name}`}
      className="fixed bottom-4 right-4 sm:right-24 z-50 flex h-[490px] w-[350px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-zinc-300 bg-white shadow-2xl dark:border-zinc-700 dark:bg-zinc-950 animate-in fade-in zoom-in-95 duration-100"
    >
      {/* Header phong cách Odoo */}
      <header className="flex h-13 shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-3.5 dark:border-zinc-800 dark:bg-zinc-900">
        <Link
          href={`/profile/${encodeURIComponent(recipient.id)}`}
          onClick={() => setIsOpen(false)}
          aria-label={`Xem hồ sơ của ${recipient.name}`}
          title={`Xem hồ sơ của ${recipient.name}`}
          className="group flex min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
        >
          <div className="relative shrink-0">
            <UserAvatar
              name={recipient.name}
              avatarUrl={recipient.avatarUrl ?? null}
              className="h-8 w-8 text-xs font-bold"
              imageSizes="32px"
            />
            <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-500 dark:border-zinc-900" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold leading-tight text-zinc-950 transition-colors group-hover:text-brand-600 dark:text-zinc-50 dark:group-hover:text-brand-400">
              {recipient.name}
            </p>
            <p className="text-[10px] text-zinc-400 dark:text-zinc-500">Trực tuyến</p>
          </div>
        </Link>

        {/* Nút thao tác: Gọi Meet, Mở toàn màn hình, Thu nhỏ, Đóng */}
        <div className="flex items-center gap-0.5 text-zinc-500 dark:text-zinc-400">
          <button
            type="button"
            disabled={isCalling || !conversationId}
            onClick={() => setMeetSummaryOpen(true)}
            className="rounded-lg p-1.5 transition-colors hover:bg-zinc-100 hover:text-brand-600 disabled:opacity-40 dark:hover:bg-zinc-800 cursor-pointer"
            title="Bắt đầu cuộc gọi Google Meet"
          >
            {isCalling ? (
              <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
            ) : (
              <Phone className="h-4 w-4" />
            )}
          </button>

          {conversationId && (
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                router.push(`/messages?conversation=${encodeURIComponent(conversationId)}`);
              }}
              className="rounded-lg p-1.5 transition-colors hover:bg-zinc-100 hover:text-brand-600 dark:hover:bg-zinc-800 cursor-pointer"
              title="Mở trong trang Tin nhắn nội bộ"
            >
              <ExternalLink className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsMinimized(true)}
            className="rounded-lg p-1.5 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 cursor-pointer"
            title="Thu nhỏ hội thoại"
          >
            <Minus className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="rounded-lg p-1.5 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 cursor-pointer"
            title="Đóng hội thoại"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Vùng hiển thị tin nhắn */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-zinc-50/50 dark:bg-zinc-950/50"
      >
        {isLoadingMessages ? (
          <div className="flex h-full items-center justify-center text-xs text-zinc-400 gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
            <span>Đang tải tin nhắn...</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center p-4">
            <p className="text-xs italic text-zinc-400 dark:text-zinc-500">
              Chưa có tin nhắn trong cuộc trò chuyện này.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.isMine;
            const isMeet = msg.type === "MEET_INVITE" && isGoogleMeetUrl(msg.content);

            if (isMeet) {
              return (
                <div
                  key={msg.id}
                  className={cn("flex flex-col gap-1", isMine ? "items-end" : "items-start")}
                >
                  <div className="max-w-[85%] rounded-xl border border-brand-200 bg-white p-3 text-xs shadow-sm dark:border-brand-900 dark:bg-zinc-900">
                    <div className="flex items-center gap-2 text-brand-700 dark:text-brand-300 font-bold mb-1">
                      <Video className="h-4 w-4 shrink-0" />
                      <span>Cuộc họp Google Meet</span>
                    </div>
                    <p className="text-[11px] text-zinc-500 mb-2">
                      {isMine ? "Bạn đã gửi lời mời họp" : "Lời mời tham gia họp"}
                    </p>
                    <a
                      href={msg.content}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 cursor-pointer"
                    >
                      Tham gia ngay
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <span className="text-[9px] text-zinc-400 px-1">
                    {formatMessageTime(msg.createdAt)}
                  </span>
                </div>
              );
            }

            return (
              <div
                key={msg.id}
                className={cn("flex flex-col gap-0.5", isMine ? "items-end" : "items-start")}
              >
                <div
                  className={cn(
                    "max-w-[82%] rounded-2xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words shadow-sm",
                    isMine
                      ? "rounded-br-xs bg-brand-600 text-white"
                      : "rounded-bl-xs border border-zinc-200 bg-white text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200",
                  )}
                >
                  {msg.content}

                  {/* Tệp đính kèm trong tin nhắn */}
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="mt-2 space-y-1.5 border-t border-white/20 pt-1.5">
                      {msg.attachments.map((att: ChatAttachmentItem) => {
                        const isImg = att.contentType.startsWith("image/");
                        return (
                          <AttachmentAiSummary key={att.id} attachment={att} enabled={canUseAi}>
                          <div
                            className={cn(
                              "flex items-center justify-between gap-2 rounded-lg p-1.5 text-[11px]",
                              isMine ? "bg-white/15" : "bg-zinc-100 dark:bg-zinc-800",
                            )}
                          >
                            <span className="flex items-center gap-1.5 min-w-0">
                              {isImg ? (
                                <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                              ) : (
                                <FileText className="h-3.5 w-3.5 shrink-0" />
                              )}
                              <span className="truncate max-w-[140px]" title={att.originalName}>
                                {att.originalName}
                              </span>
                            </span>
                            <a
                              href={att.downloadUrl}
                              download
                              target="_blank"
                              rel="noreferrer"
                              className="shrink-0 p-1 hover:opacity-80"
                              title="Tải xuống"
                            >
                              <Download className="h-3 w-3" />
                            </a>
                          </div>
                          </AttachmentAiSummary>
                        );
                      })}
                    </div>
                  )}
                </div>
                <span className="text-[9px] text-zinc-400 px-1">
                  {formatMessageTime(msg.createdAt)}
                </span>
              </div>
            );
          })
        )}
      </div>

      {/* Khung xem trước tệp chọn gửi */}
      {selectedFiles.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-t border-zinc-200 bg-zinc-50 p-2 dark:border-zinc-800 dark:bg-zinc-900 max-h-24 overflow-y-auto">
          {selectedFiles.map((file, idx) => (
            <div
              key={`${file.name}-${idx}`}
              className="flex items-center gap-1 rounded bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700"
            >
              <Paperclip className="h-3 w-3 shrink-0 text-zinc-400" />
              <span className="max-w-[120px] truncate">{file.name}</span>
              <span className="text-[10px] text-zinc-400">({formatBytes(file.size)})</span>
              <button
                type="button"
                onClick={() => removeFile(idx)}
                className="ml-1 text-zinc-400 hover:text-red-500"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Popover chọn nhanh emoji */}
      {showEmojiPicker && (
        <div className="flex flex-wrap gap-1 border-t border-zinc-200 bg-white p-2 dark:border-zinc-800 dark:bg-zinc-900">
          {QUICK_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                setContent((prev) => prev + emoji);
                setShowEmojiPicker(false);
                textareaRef.current?.focus();
              }}
              className="h-7 w-7 rounded hover:bg-zinc-100 text-sm flex items-center justify-center dark:hover:bg-zinc-800"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {/* Footer nhập tin nhắn (Ảnh 3 Odoo style) */}
      <footer className="border-t border-zinc-200 bg-white p-2.5 dark:border-zinc-800 dark:bg-zinc-900">
        <form onSubmit={handleSendMessage} className="flex items-end gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={CHAT_ATTACHMENT_ACCEPT}
            onChange={handleFileChange}
            className="hidden"
          />

          <div className="flex-1 relative rounded-lg border border-zinc-300 bg-zinc-50 focus-within:border-brand-500 focus-within:bg-white dark:border-zinc-700 dark:bg-zinc-950 dark:focus-within:bg-zinc-950 transition-colors">
            <textarea
              ref={textareaRef}
              rows={1}
              value={content}
              maxLength={CHAT_MESSAGE_MAX_LENGTH}
              onChange={(e) => setContent(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handleComposerPaste}
              placeholder={`Nhắn cho ${recipient.name}...`}
              className="w-full resize-none bg-transparent px-3 py-2 text-xs text-zinc-900 focus:outline-none dark:text-zinc-100 max-h-24 placeholder:text-zinc-400"
            />
          </div>

          {/* Nút Emoji */}
          <button
            type="button"
            onClick={() => setShowEmojiPicker((prev) => !prev)}
            className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
            title="Thêm biểu tượng cảm xúc"
          >
            <Smile className="h-4 w-4" />
          </button>

          {/* Nút Đính kèm file */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isSending || selectedFiles.length >= MAX_FILES_PER_BATCH}
            className="shrink-0 cursor-pointer rounded-lg p-2 text-zinc-400 hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-45 dark:hover:text-brand-300"
            aria-label="Đính kèm tệp"
            title="Đính kèm tệp"
          >
            <Paperclip className="h-4 w-4" />
          </button>

          <SpeechInputButton key={conversationId} inputRef={textareaRef} onChange={setContent} scopeKey={conversationId} disabled={isSending || isLoadingMessages || !conversationId} className="h-8 w-8" />

          {/* Nút Gửi */}
          <button
            type="submit"
            disabled={(!content.trim() && selectedFiles.length === 0) || isSending}
            className="rounded-lg bg-brand-600 p-2 text-white hover:bg-brand-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
            title="Gửi tin nhắn (Enter)"
          >
            {isSending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
          </button>
        </form>
      </footer>
      {meetSummaryOpen && (
        <MeetingSummaryPrompt pending={isCalling} onChoose={summarize => void handleCall(summarize)}
          onBack={() => setMeetSummaryOpen(false)} />
      )}
    </div>
  );
}
