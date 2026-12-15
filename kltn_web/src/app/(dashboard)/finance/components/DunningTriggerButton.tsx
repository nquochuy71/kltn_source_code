"use client";

import { useTransition } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { triggerDunningAction } from "@/modules/finance/actions";
import { toast } from "sonner";

export function DunningTriggerButton() {
  const [isPending, startTransition] = useTransition();

  const handleDunningScan = () => {
    startTransition(async () => {
      try {
        const res = await triggerDunningAction();
        if (res.success) {
          toast.success(res.message);
        } else {
          toast.error(res.error || "Gặp lỗi khi quét nhắc nợ");
        }
      } catch {
        toast.error("Không thể kết nối đến máy chủ");
      }
    });
  };

  return (
    <button
      onClick={handleDunningScan}
      disabled={isPending}
      className="inline-flex min-h-9 items-center gap-2 rounded-md border border-amber-500 px-4 py-2 text-xs font-semibold text-amber-700 transition-colors hover:bg-amber-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/30 disabled:opacity-50 dark:text-amber-400"
    >
      {isPending ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <AlertTriangle className="h-3.5 w-3.5" />
      )}
      <span>Quét Nhắc Nợ Leo Thang</span>
    </button>
  );
}
