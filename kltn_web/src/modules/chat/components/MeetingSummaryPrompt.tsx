"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Loader2 } from "lucide-react";
import { useEffect, useRef } from "react";

export const meetingSummaryQuestion = "Bạn có muốn tóm tắt cuộc họp này không?";

type SummaryOptionsProps = {
  pending: boolean;
  onChoose: (summarize: boolean) => void;
  onBack: () => void;
  backLabel?: string;
};

const actionButton = "inline-flex min-h-9 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50";

export function MeetingSummaryOptions({ pending, onChoose, onBack, backLabel = "Hủy" }: SummaryOptionsProps) {
  const backButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { backButton.current?.focus(); }, []);

  return (
    <>
      {pending && (
        <p className="flex items-center gap-2 text-sm text-zinc-600" role="status">
          <Loader2 size={16} className="animate-spin text-brand-600" aria-hidden="true" />
          Đang gửi lời mời…
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button ref={backButton} type="button" disabled={pending} onClick={onBack}
          className={`${actionButton} mr-auto text-zinc-600 hover:bg-zinc-100`}>
          {backLabel}
        </button>
        <button type="button" disabled={pending} onClick={() => onChoose(false)}
          className={`${actionButton} border border-brand-200 text-brand-700 hover:bg-brand-50`}>
          Không, chỉ gửi lời mời
        </button>
        <button type="button" disabled={pending} onClick={() => onChoose(true)}
          className={`${actionButton} bg-brand-600 text-white hover:bg-brand-700`}>
          Có
        </button>
      </div>
    </>
  );
}

export function MeetingSummaryPrompt({ pending, onChoose, onBack }: Omit<SummaryOptionsProps, "backLabel">) {
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !pending) onBack(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-zinc-950/45" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-xl border border-brand-200 bg-white p-5 shadow-xl">
          <div>
            <Dialog.Title className="text-base font-semibold text-zinc-950">{meetingSummaryQuestion}</Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-zinc-600">
              Lời mời Google Meet sẽ được gửi sau khi bạn chọn.
            </Dialog.Description>
          </div>
          <MeetingSummaryOptions pending={pending} onChoose={onChoose} onBack={onBack} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
