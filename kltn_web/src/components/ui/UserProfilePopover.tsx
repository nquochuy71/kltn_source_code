"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { BriefcaseBusiness, Building2, LoaderCircle, Mail, MessageSquareText, UserRound } from "lucide-react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { ROLE_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getUserQuickInfoAction } from "@/modules/admin/user-actions";
import { openMiniChat } from "@/modules/chat/components/FloatingChatWidget";

export type AssigneeInfo = {
  id?: string;
  name: string;
  email?: string | null;
  role?: string | null;
  department?: string | null;
  position?: string | null;
  avatarUrl?: string | null;
};

type PopoverPosition = { top?: number; bottom?: number; left: number; width: number; maxHeight: number };

export function UserProfilePopover({
  assignee,
  viewerUserId,
  trigger,
  className,
  portalContainer,
  onNavigate,
}: {
  assignee: AssigneeInfo | null;
  viewerUserId?: string;
  trigger?: React.ReactNode;
  className?: string;
  portalContainer?: HTMLElement | null;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<PopoverPosition | null>(null);
  const [extraDetails, setExtraDetails] = useState<AssigneeInfo | null>(null);
  const [openingChat, setOpeningChat] = useState(false);
  const open = position !== null;

  useEffect(() => {
    if (!open) return;
    popoverRef.current?.focus({ preventScroll: true });
    const closeOnOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !popoverRef.current?.contains(target)) {
        setPosition(null);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setPosition(null);
        triggerRef.current?.focus();
      }
    };
    const closeOnViewportChange = () => setPosition(null);
    const closeOnScroll = (event: Event) => {
      if (!(event.target instanceof Node && popoverRef.current?.contains(event.target))) setPosition(null);
    };
    document.addEventListener("mousedown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    window.addEventListener("resize", closeOnViewportChange);
    window.addEventListener("scroll", closeOnScroll, true);
    return () => {
      document.removeEventListener("mousedown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("resize", closeOnViewportChange);
      window.removeEventListener("scroll", closeOnScroll, true);
    };
  }, [open]);

  if (!assignee) {
    return <span className="inline-flex items-center gap-1.5 text-zinc-400"><UserRound className="h-3.5 w-3.5 text-zinc-400" />Chưa phân công</span>;
  }

  const active: AssigneeInfo = {
    ...assignee,
    ...(extraDetails && (extraDetails.id === assignee.id || extraDetails.name === assignee.name) ? extraDetails : {}),
  };

  const togglePopover = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (open) {
      setPosition(null);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const margin = 12;
    const gap = 8;
    const width = Math.min(304, window.innerWidth - margin * 2);
    const below = window.innerHeight - rect.bottom - gap - margin;
    const above = rect.top - gap - margin;
    const openAbove = below < 210 && above > below;
    setPosition({
      ...(openAbove ? { bottom: window.innerHeight - rect.top + gap } : { top: rect.bottom + gap }),
      left: Math.min(Math.max(margin, rect.left), window.innerWidth - width - margin),
      width,
      maxHeight: Math.max(0, openAbove ? above : below),
    });

    // Nếu thông tin bị thiếu (chưa có email hoặc department hoặc position), tự động nạp từ server
    if ((!active.email || !active.department) && (assignee.id || assignee.name)) {
      try {
        const full = await getUserQuickInfoAction({
          userId: assignee.id,
          name: assignee.name,
        });
        if (full) {
          setExtraDetails(full);
        }
      } catch {
        // Giữ thông tin cơ bản hiện tại nếu không lấy được
      }
    }
  };

  const startChat = async () => {
    if (openingChat || !active.id || (viewerUserId && active.id === viewerUserId)) return;
    setOpeningChat(true);
    try {
      const response = await fetch("/api/chat/conversations/direct", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipientId: active.id }),
      });
      const payload = (await response.json()) as {
        success?: boolean;
        data?: { id?: string };
        message?: string;
      };
      if (!response.ok || !payload.success || !payload.data?.id) {
        throw new Error(payload.message || "Không thể tạo cuộc trò chuyện nội bộ.");
      }
      setPosition(null);
      openMiniChat({
        recipientId: active.id,
        recipientName: active.name,
        recipientAvatar: active.avatarUrl,
        conversationId: payload.data.id,
      });
      onNavigate?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Không thể mở cuộc trò chuyện nội bộ.");
    } finally {
      setOpeningChat(false);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={togglePopover}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={cn(
          "inline-flex items-center cursor-pointer text-left focus-visible:outline-none",
          !trigger && "gap-1.5 font-medium text-zinc-800 hover:text-brand-700 focus-visible:underline dark:text-zinc-200 dark:hover:text-brand-300",
          className,
        )}
      >
        {trigger ? (
          trigger
        ) : (
          <>
            <UserAvatar name={active.name} avatarUrl={active.avatarUrl ?? null} className="h-5 w-5 border-0 text-[8px]" imageSizes="20px" />
            <span>{active.name}</span>
          </>
        )}
      </button>

      {position &&
        createPortal(
          <div
            ref={popoverRef}
            style={position}
            data-user-profile-popover
            tabIndex={-1}
            className="fixed z-[130] overflow-y-auto rounded-lg border border-zinc-300 bg-white p-4 text-left shadow-xl dark:border-zinc-700 dark:bg-zinc-900 animate-in fade-in zoom-in-95 duration-100"
            role="dialog"
            aria-label={`Thông tin ${active.name}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <UserAvatar name={active.name} avatarUrl={active.avatarUrl ?? null} className="h-12 w-12 text-sm" imageSizes="48px" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-zinc-950 dark:text-zinc-50">{active.name}</p>
                {active.position && (
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-zinc-600 dark:text-zinc-300">
                    <BriefcaseBusiness className="h-3 w-3 shrink-0" />
                    <span className="truncate">{active.position}</span>
                  </p>
                )}
                {active.department && (
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-zinc-500">
                    <Building2 className="h-3 w-3 shrink-0" />
                    <span className="truncate">{active.department}</span>
                  </p>
                )}
                {active.email && (
                  <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-zinc-500">
                    <Mail className="h-3 w-3 shrink-0" />
                    <span className="truncate">{active.email}</span>
                  </p>
                )}
                {active.role && (
                  <p className="mt-1 text-[11px] font-semibold text-brand-700 dark:text-brand-300">
                    {ROLE_LABEL[active.role as keyof typeof ROLE_LABEL] ?? active.role}
                  </p>
                )}
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-700">
              {active.id && (!viewerUserId || active.id !== viewerUserId) && (
                <button
                  type="button"
                  disabled={openingChat}
                  onClick={startChat}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:cursor-wait disabled:opacity-60 cursor-pointer"
                >
                  {openingChat ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <MessageSquareText className="h-3.5 w-3.5" />}
                  Gửi tin
                </button>
              )}
              {active.id ? (
                <button
                  type="button"
                  onClick={() => {
                    onNavigate?.();
                    router.push(`/profile/${encodeURIComponent(active.id!)}`);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 hover:border-brand-500 hover:text-brand-700 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-200 cursor-pointer"
                >
                  <UserRound className="h-3.5 w-3.5" /> Xem hồ sơ
                </button>
              ) : null}
            </div>
          </div>,
          portalContainer ?? document.body,
        )}
    </>
  );
}
