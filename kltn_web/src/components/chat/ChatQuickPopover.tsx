"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowUpRight,
  Loader2,
  MessageCircle,
  MessagesSquare,
} from "lucide-react";
import { UserAvatar } from "@/components/ui/UserAvatar";
import type { ChatConversationSummary } from "@/modules/chat/types";
import { openMiniChat } from "@/modules/chat/components/FloatingChatWidget";

type LoadState = "idle" | "loading" | "success" | "error";

function formatConversationTime(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return new Intl.DateTimeFormat("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  }
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
  }).format(date);
}

function conversationPreview(conversation: ChatConversationSummary) {
  if (!conversation.lastMessage) return "Chưa có tin nhắn";
  if (conversation.lastMessage.type === "MEET_INVITE") return "Lời mời tham gia Google Meet";
  if (!conversation.lastMessage.content && conversation.lastMessage.attachments.length > 0) {
    return `Đã gửi ${conversation.lastMessage.attachments.length} tệp`;
  }
  return conversation.lastMessage.content;
}

function isRealtimeMessage(value: unknown): value is {
  type: "message.created";
  message: { conversationId: string };
} {
  if (!value || typeof value !== "object") return false;
  const event = value as {
    type?: unknown;
    message?: { conversationId?: unknown };
  };
  return event.type === "message.created"
    && typeof event.message?.conversationId === "string";
}

export function ChatQuickPopover() {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [loadState, setLoadState] = useState<LoadState>("idle");
  const [conversations, setConversations] = useState<ChatConversationSummary[]>([]);

  const loadConversations = useCallback(async () => {
    setLoadState("loading");
    try {
      const response = await fetch("/api/chat/conversations", { cache: "no-store" });
      const payload = await response.json().catch(() => null) as {
        success?: boolean;
        data?: ChatConversationSummary[];
      } | null;
      if (!response.ok || !payload?.success || !payload.data) {
        throw new Error("Không thể tải hội thoại.");
      }
      setConversations(payload.data.filter((conversation) => conversation.participant));
      setLoadState("success");
    } catch {
      setLoadState("error");
    }
  }, []);

  const togglePopover = () => {
    if (isOpen) {
      setIsOpen(false);
      return;
    }
    setIsOpen(true);
    void loadConversations();
  };

  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const source = new EventSource("/api/chat/stream");
    source.onmessage = (rawEvent) => {
      try {
        if (isRealtimeMessage(JSON.parse(rawEvent.data))) {
          void loadConversations();
        }
      } catch {
        // Bỏ qua sự kiện SSE không hợp lệ; danh sách sẽ đồng bộ ở lần mở tiếp theo.
      }
    };
    return () => source.close();
  }, [isOpen, loadConversations]);

  const openConversation = (conversation: ChatConversationSummary) => {
    setIsOpen(false);
    if (conversation.participant) {
      openMiniChat({
        recipientId: conversation.participant.id,
        recipientName: conversation.participant.name,
        recipientAvatar: conversation.participant.avatarUrl,
        conversationId: conversation.id,
      });
    } else {
      router.push(`/messages?conversation=${encodeURIComponent(conversation.id)}`);
    }
  };

  const openMessages = () => {
    setIsOpen(false);
    router.push("/messages");
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={togglePopover}
        aria-label="Mở chat nội bộ"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls="quick-chat-popover"
        title="Chat nội bộ"
        className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200/80 text-zinc-600 transition-colors hover:border-brand-200 hover:bg-brand-50/60 hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-zinc-800 dark:text-zinc-300 dark:hover:border-brand-900 dark:hover:bg-brand-950/40 dark:hover:text-brand-400"
      >
        <MessageCircle className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>

      {isOpen && (
        <div
          id="quick-chat-popover"
          role="dialog"
          aria-label="Hội thoại gần đây"
          className="absolute right-0 z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-2xl shadow-black/15 dark:border-zinc-800 dark:bg-zinc-950"
        >
          <div className="flex h-11 items-center justify-between border-b border-zinc-100 bg-zinc-50/60 px-3.5 dark:border-zinc-800 dark:bg-zinc-900/60">
            <div className="flex items-center gap-2">
              <MessagesSquare className="h-4 w-4 text-brand-600 dark:text-brand-400" aria-hidden="true" />
              <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">Chat</span>
            </div>
            <button
              type="button"
              onClick={openMessages}
              className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-brand-700 transition-colors hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-brand-300 dark:hover:bg-brand-950/50"
            >
              Mở tin nhắn
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="max-h-[min(340px,60vh)] overflow-y-auto overscroll-contain">
            {loadState === "loading" && conversations.length === 0 ? (
              <div className="flex h-32 items-center justify-center gap-2 text-xs text-zinc-500">
                <Loader2 className="h-4 w-4 animate-spin text-brand-500" aria-hidden="true" />
                Đang tải hội thoại...
              </div>
            ) : loadState === "error" ? (
              <div className="flex h-36 flex-col items-center justify-center px-4 text-center">
                <AlertCircle className="h-5 w-5 text-red-500" aria-hidden="true" />
                <p className="mt-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Không thể tải hội thoại
                </p>
                <button
                  type="button"
                  onClick={() => void loadConversations()}
                  className="mt-2 text-[11px] font-semibold text-brand-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-brand-400"
                >
                  Thử lại
                </button>
              </div>
            ) : loadState === "success" && conversations.length === 0 ? (
              <div className="flex h-36 flex-col items-center justify-center px-4 text-center">
                <MessageCircle className="h-6 w-6 text-zinc-400" aria-hidden="true" />
                <p className="mt-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Chưa có cuộc trò chuyện
                </p>
                <button
                  type="button"
                  onClick={openMessages}
                  className="mt-1 text-[11px] font-semibold text-brand-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-brand-400"
                >
                  Bắt đầu chat
                </button>
              </div>
            ) : (
              conversations.map((conversation) => {
                const participant = conversation.participant;
                if (!participant) return null;
                return (
                  <button
                    key={conversation.id}
                    type="button"
                    onClick={() => openConversation(conversation)}
                    className="flex h-[68px] w-full items-center gap-3 border-b border-zinc-100 px-3.5 text-left transition-colors last:border-b-0 hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 dark:border-zinc-800 dark:hover:bg-zinc-900 cursor-pointer"
                  >
                    <UserAvatar
                      name={participant.name}
                      avatarUrl={participant.avatarUrl}
                      className="h-9 w-9 border-brand-200 bg-brand-50 text-xs dark:border-brand-800 dark:bg-brand-950/60"
                      imageSizes="36px"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                          {participant.name}
                        </span>
                        <span className="ml-auto shrink-0 text-[10px] text-zinc-400">
                          {formatConversationTime(conversation.lastMessageAt)}
                        </span>
                      </span>
                      <span className="mt-1 block truncate text-xs text-zinc-500">
                        {conversationPreview(conversation)}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
