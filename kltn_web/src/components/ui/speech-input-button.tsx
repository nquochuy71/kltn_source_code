"use client";

import { useEffect, useState, useSyncExternalStore, type RefObject } from "react";
import { usePathname } from "next/navigation";
import { Loader2, Mic, Square } from "lucide-react";
import { toast } from "sonner";
import { SpeechInputSession, speechAvailability } from "@/lib/speech-input";
import { cn } from "@/lib/utils";

const subscribeAvailability = () => () => {};
const serverAvailability = () => "unsupported" as const;
const serverPhase = () => "idle" as const;

export function SpeechInputButton({ inputRef, onChange, scopeKey, disabled = false, className }: {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onChange: (value: string) => void;
  scopeKey: string | null;
  disabled?: boolean;
  className?: string;
}) {
  const pathname = usePathname();
  const availability = useSyncExternalStore(subscribeAvailability, speechAvailability, serverAvailability);
  const [session] = useState(() => new SpeechInputSession());
  const phase = useSyncExternalStore(session.subscribe, session.getSnapshot, serverPhase);
  const active = phase !== "idle";

  useEffect(() => {
    session.bind({ input: () => inputRef.current, onText: onChange, onError: message => toast.error(message) });
    if (disabled) session.cancel();
    const input = inputRef.current;
    const form = input?.form;
    const hide = () => { if (document.hidden) session.cancel(); };
    const blur = () => { if (session.getSnapshot() === "listening") session.cancel(); };
    const sendKey = (event: KeyboardEvent) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) session.cancel();
    };
    // A typed edit or explicit send takes ownership back from speech input.
    input?.addEventListener("input", session.cancel);
    input?.addEventListener("keydown", sendKey, true);
    form?.addEventListener("submit", session.cancel, true);
    window.addEventListener("blur", blur);
    document.addEventListener("visibilitychange", hide);
    return () => {
      session.cancel();
      input?.removeEventListener("input", session.cancel);
      input?.removeEventListener("keydown", sendKey, true);
      form?.removeEventListener("submit", session.cancel, true);
      window.removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [session, inputRef, onChange, scopeKey, pathname, disabled]);

  // Also catch programmatic edits (emoji, slash commands, new/cleared drafts).
  useEffect(() => { session.reconcile(); });

  const label = active ? "Dừng nhập giọng nói" : "Nhập bằng giọng nói";
  const title = availability === "unsupported" ? "Trình duyệt chưa hỗ trợ nhập bằng giọng nói"
    : availability === "insecure" ? "Mở trang bằng HTTPS hoặc localhost để sử dụng micro"
    : phase === "starting" ? "Đang bật micro. Bấm để hủy"
    : phase === "stopping" ? "Đang hoàn tất nhận dạng. Bấm để hủy"
    : active ? "Đang nghe tiếng Việt. Bấm để dừng" : label;
  const Icon = phase === "starting" || phase === "stopping" ? Loader2 : active ? Square : Mic;

  return <span title={title} className="inline-flex shrink-0">
    <button type="button" aria-label={label} aria-pressed={active} title={title}
      disabled={disabled || availability !== "available"}
      onClick={() => { if (active) session.stop(); else session.start(); }}
      className={cn("inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-40 dark:text-zinc-400 dark:hover:text-brand-300", active && "bg-red-50 text-red-600 hover:text-red-700 dark:bg-red-950/30 dark:text-red-400", className)}>
      <Icon className={cn("h-4 w-4", (phase === "starting" || phase === "stopping") && "motion-safe:animate-spin")} aria-hidden="true" />
    </button>
    <span role="status" aria-live="polite" className="sr-only">{active ? title : ""}</span>
  </span>;
}
