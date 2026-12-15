"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ListTodo, Plus, X } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { toast } from "sonner";
import { formatMonthPeriod } from "@/components/ui/date-field";
import { useDashboardQueryCache } from "@/components/shell/DashboardQuerySession";
import { createAdHocTaskAction } from "./actions";
import { CreateAdHocTaskForm, type AdHocTaskFormValues } from "./CreateAdHocTaskForm";

export interface CreateAdHocTaskModalProps {
  customers: { id: string; name: string; fileCode?: string | null }[];
  staff: { id: string; name: string }[];
  currentUserId: string;
  defaultSelf?: boolean;
  buttonLabel?: string;
  buttonVariant?: "primary" | "secondary" | "outline";
  buttonClassName?: string;
}

export function CreateAdHocTaskModal({
  customers,
  staff,
  currentUserId,
  defaultSelf = true,
  buttonLabel,
  buttonVariant = "primary",
  buttonClassName,
}: CreateAdHocTaskModalProps) {
  const router = useRouter();
  const cache = useDashboardQueryCache();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit(values: AdHocTaskFormValues, files: File[]) {
    if (pending) return;
    startTransition(async () => {
      const attachments = new FormData();
      files.forEach(file => attachments.append("files", file));
      const result = await createAdHocTaskAction(values, files.length ? attachments : undefined).catch(() => ({
        ok: false as const,
        data: undefined,
        error: "Không thể gửi yêu cầu tạo việc. Vui lòng thử lại.",
      }));
      if (!result.ok) {
        toast.error(result.error || "Không thể khởi tạo công việc");
        return;
      }

      const createdCount = result.data?.createdCount ?? 1;
      const firstTaskId = result.data?.ids[0];
      const periodLabel = formatMonthPeriod(result.data?.period);
      toast.success(
        values.isSelfAssigned
          ? "Đã tạo công việc cá nhân"
          : `Đã giao việc cho ${createdCount} nhân sự`,
        {
          description: periodLabel ? `Kỳ công việc ${periodLabel}` : undefined,
          action: firstTaskId ? {
            label: createdCount > 1 ? "Xem lượt giao" : "Xem công việc",
            onClick: () => router.push(`/tasks/${encodeURIComponent(firstTaskId)}`),
          } : undefined,
        },
      );
      setOpen(false);
      cache?.markStale("work", "calendar");
      router.refresh();
    });
  }

  const label = buttonLabel || (defaultSelf ? "Tạo việc" : "Giao việc mới");

  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!pending) setOpen(next); }}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          className={
            buttonClassName ||
            (buttonVariant === "primary"
              ? "inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-brand-700 transition-colors cursor-pointer"
              : buttonVariant === "outline"
              ? "inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
              : "inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer")
          }
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>{label}</span>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={event => {
            const titleInput = (event.currentTarget as HTMLElement).querySelector<HTMLInputElement>('input[name="title"]');
            if (!titleInput) return;
            event.preventDefault();
            titleInput.focus();
          }}
          onPointerDownOutside={event => event.preventDefault()}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950"
        >
          <div className="flex items-center gap-2.5 border-b border-zinc-200 bg-zinc-50/70 px-6 py-4 pr-14 dark:border-zinc-800 dark:bg-zinc-900/50">
            <div className="rounded-lg border border-brand-200 bg-brand-50 p-2 text-brand-600 dark:border-brand-800 dark:bg-brand-950/60 dark:text-brand-400">
              <ListTodo className="h-5 w-5" aria-hidden="true" />
            </div>
            <Dialog.Title className="text-base font-bold text-zinc-900 dark:text-zinc-50">
              Phân công công việc
            </Dialog.Title>
          </div>
          <CreateAdHocTaskForm
            customers={customers} staff={staff} currentUserId={currentUserId} defaultSelf={defaultSelf} pending={pending}
            className="min-h-0 flex-1 overflow-y-auto p-6" onCancel={() => setOpen(false)} onSubmit={submit}
          />
          <Dialog.Close
            aria-label="Đóng hộp tạo việc"
            disabled={pending}
            className="absolute right-5 top-5 rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

