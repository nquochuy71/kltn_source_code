"use client";

import { useId, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { setContractStatusAction } from "./actions";
import { contractEditorBlockReason, useContractEditorState } from "./ContractEditorState";

export function ContractStatusButtons({ id, status, isRenewal = false, canActivate = false, activationBlockedReason = null }: { id: string; status: string; isRenewal?: boolean; canActivate?: boolean; activationBlockedReason?: string | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const editor = useContractEditorState();
  const reasonId = useId();
  const activationReason = contractEditorBlockReason(editor) ?? activationBlockedReason;

  function change(next: string, msg: string) {
    if (pending || (next === "ACTIVE" && activationReason)) return;
    startTransition(async () => {
      const res = await setContractStatusAction(id, next);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(msg);
      router.refresh();
    });
  }

  const btnCls = "rounded-lg px-4 py-2 text-xs font-semibold  transition-all";

  return (
    <div className="flex flex-wrap gap-2">
      {status === "DRAFT" && canActivate && (
        <span title={activationReason ?? undefined}>
        <button
          type="button"
          onClick={() => change("ACTIVE", "Đã kích hoạt hợp đồng")} 
          disabled={pending || !!activationReason}
          aria-describedby={activationReason ? reasonId : undefined}
          className={`${btnCls} bg-brand-500 hover:bg-brand-600 text-white disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-brand-500`}
        >
          Kích hoạt (ACTIVE)
        </button>
        {activationReason && <span id={reasonId} className="sr-only">{activationReason}</span>}
        </span>
      )}
      {status === "ACTIVE" && (
        <>
          <button 
            onClick={() => change("EXPIRED", "Đã đánh dấu hết hạn")} 
            disabled={pending}
            className={`${btnCls} border border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-300`}
          >
            Đánh dấu hết hạn
          </button>
          {!isRenewal && <button
            onClick={() => change("DRAFT", "Đã đưa về nháp")} 
            disabled={pending}
            className={`${btnCls} border border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-300`}
          >
            Đưa về nháp
          </button>}
        </>
      )}
    </div>
  );
}
