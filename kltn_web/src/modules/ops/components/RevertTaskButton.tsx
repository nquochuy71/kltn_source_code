"use client";

import { useState, useTransition, type FormEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { revertTaskAction } from "../actions";

export function RevertTaskButton({
  taskId,
  label = "Hoàn tác",
  disabled,
  onChanged,
}: {
  taskId: string;
  label?: string;
  disabled?: boolean;
  onChanged?: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function changeOpen(next: boolean) {
    if (pending) return;
    setOpen(next);
    if (next) {
      setReason("");
      setError("");
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedReason = reason.trim();
    if (!trimmedReason || pending || disabled) return;
    setError("");
    startTransition(async () => {
      try {
        const result = await revertTaskAction(taskId, trimmedReason);
        if (!result.success) {
          setError(result.error || "Không thể gửi yêu cầu làm lại.");
          return;
        }
        setOpen(false);
        toast.success("Đã gửi yêu cầu làm lại");
        if (onChanged) onChanged();
        else router.refresh();
      } catch {
        setError("Không thể gửi yêu cầu làm lại. Vui lòng thử lại.");
      }
    });
  }

  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Trigger disabled={disabled}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-orange-300 px-2 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-50 focus-visible:outline-2 focus-visible:outline-orange-500 disabled:opacity-50 dark:border-orange-800 dark:text-orange-300 dark:hover:bg-orange-950/30">
        <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> {label}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[1100] bg-black/60" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[1101] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-800 dark:bg-zinc-950">
          <Dialog.Title className="font-semibold text-zinc-900 dark:text-zinc-100">Yêu cầu làm lại</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-zinc-500">Ghi rõ sai sót và nội dung cần chỉnh sửa.</Dialog.Description>
          <form className="mt-4 space-y-3" onSubmit={submit}>
            <label className="block space-y-1.5 text-sm font-medium text-zinc-700 dark:text-zinc-300">
              <span>Lý do làm lại <span className="text-red-600" aria-hidden="true">*</span></span>
              <textarea required rows={3} value={reason} onChange={event => setReason(event.target.value)} disabled={pending}
                className="w-full resize-y rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500 dark:border-zinc-700" />
            </label>
            {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
            <div className="flex justify-end gap-2">
              <Dialog.Close disabled={pending} className="rounded-md border border-zinc-200 px-3 py-2 text-sm hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900">Hủy</Dialog.Close>
              <button type="submit" disabled={pending || disabled || !reason.trim()}
                className="rounded-md bg-brand-600 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
                {pending ? "Đang gửi…" : "Gửi yêu cầu"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
