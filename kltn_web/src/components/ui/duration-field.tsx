"use client";

import { useId, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { WheelPicker, WheelPickerWrapper } from "@ncdai/react-wheel-picker";
import "@ncdai/react-wheel-picker/style.css";
import { Clock3, X } from "lucide-react";
import { formatDurationMinutes, MAX_DURATION_MINUTES, MIN_DURATION_MINUTES } from "@/lib/duration";

const HOURS = Array.from({ length: Math.floor(MAX_DURATION_MINUTES / 60) + 1 }, (_, value) => ({ value, label: String(value).padStart(2, "0") }));
const MINUTES = Array.from({ length: 60 }, (_, value) => ({ value, label: String(value).padStart(2, "0") }));
const wheelClasses = {
  optionItem: "text-zinc-500 tabular-nums dark:text-zinc-400",
  highlightWrapper: "border-y border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-400",
  highlightItem: "text-lg font-semibold tabular-nums",
};

export function DurationField({ id, value, onChange, disabled = false, describedBy }: {
  id?: string; value: number; onChange: (minutes: number) => void; disabled?: boolean; describedBy?: string;
}) {
  const [open, setOpen] = useState(false);
  return <Dialog.Root open={open} onOpenChange={setOpen}>
    <Dialog.Trigger asChild><button id={id} type="button" disabled={disabled} aria-describedby={describedBy} className="inline-flex h-10 min-w-44 items-center justify-between gap-4 rounded-lg border border-zinc-200 bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950"><span>{formatDurationMinutes(value)}</span><Clock3 aria-hidden="true" className="h-4 w-4 text-zinc-500" /></button></Dialog.Trigger>
    <Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" /><Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-80 max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-zinc-200 bg-white p-5 text-zinc-900 shadow-xl focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-white">
      <Dialog.Title className="pr-6 text-base font-semibold">Chọn thời gian chờ</Dialog.Title>
      <Dialog.Description className="mt-1 text-xs text-zinc-500">Chọn số giờ và phút trước khi báo cấp trên.</Dialog.Description>
      <Dialog.Close asChild><button type="button" aria-label="Đóng bộ chọn thời gian" className="absolute right-3 top-3 rounded p-1 text-zinc-500 hover:text-zinc-900 focus-visible:outline-brand-500 dark:hover:text-white"><X className="h-4 w-4" /></button></Dialog.Close>
      {open && <DurationPicker value={value} disabled={disabled} onSelect={minutes => { onChange(minutes); setOpen(false); }} />}
    </Dialog.Content></Dialog.Portal>
  </Dialog.Root>;
}

function DurationPicker({ value, disabled, onSelect }: { value: number; disabled: boolean; onSelect: (minutes: number) => void }) {
  const [hours, setHours] = useState(() => Math.floor(value / 60)), [minutes, setMinutes] = useState(() => value % 60);
  const hourId = useId(), minuteId = useId(), total = hours * 60 + minutes;
  return <div className="mt-5">
    <div className="grid grid-cols-2 text-center text-xs font-medium text-zinc-500"><p id={hourId}>Giờ</p><p id={minuteId}>Phút</p></div>
    <WheelPickerWrapper className="mt-1 rounded-lg bg-white dark:bg-zinc-950">
      <div role="group" aria-labelledby={hourId} className="min-w-0 flex-1"><WheelPicker options={HOURS} value={hours} onValueChange={setHours} infinite={false} optionItemHeight={36} visibleCount={20} classNames={wheelClasses} /></div>
      <div role="group" aria-labelledby={minuteId} className="min-w-0 flex-1"><WheelPicker options={MINUTES} value={minutes} onValueChange={setMinutes} infinite={false} optionItemHeight={36} visibleCount={20} classNames={wheelClasses} /></div>
    </WheelPickerWrapper>
    <p aria-live="polite" className={`mt-3 text-center text-sm ${total < MIN_DURATION_MINUTES ? "text-red-600" : "text-zinc-500"}`}>{total < MIN_DURATION_MINUTES ? "Chọn ít nhất 1 phút." : formatDurationMinutes(total)}</p>
    <div className="mt-4 flex justify-end gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800"><Dialog.Close asChild><button type="button" className="h-9 rounded-lg border border-zinc-200 px-3 text-sm focus-visible:outline-brand-500 dark:border-zinc-700">Hủy</button></Dialog.Close><button type="button" disabled={disabled || total < MIN_DURATION_MINUTES} onClick={() => onSelect(total)} className="h-9 rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600 focus-visible:outline-brand-500 disabled:opacity-50">Chọn</button></div>
  </div>;
}
