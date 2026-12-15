"use client";

import { useState } from "react";
import { AlertTriangle, Check, Loader2, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { resolveAiMutationConfirmation } from "../chat-client";
import type { AiMutationConfirmation } from "../schema";

type Props = {
  confirmation: AiMutationConfirmation;
  compact?: boolean;
  onResolved: (confirmation: AiMutationConfirmation, message: string) => void;
};

const ACTION_LABELS: Record<AiMutationConfirmation["action"], string> = {
  create: "Tạo mới",
  update: "Cập nhật",
  delete: "Xóa",
};

const STATUS_LABELS: Record<AiMutationConfirmation["status"], string> = {
  pending: "Chờ xác nhận",
  confirmed: "Đã thực hiện",
  cancelled: "Đã hủy",
  expired: "Đã hết hạn",
};

const RESOURCE_LABELS: Record<AiMutationConfirmation["resource"], string> = {
  customer: "khách hàng",
  task: "công việc",
  dynamic_tool: "Dynamic Tool",
  dashboard: "Dashboard",
};

export function AiMutationConfirmationCard({ confirmation, compact = false, onResolved }: Props) {
  const [isResolving, setIsResolving] = useState(false);

  async function resolve(decision: "confirm" | "cancel") {
    if (isResolving || confirmation.status !== "pending" || confirmation.resource !== "dashboard") return;
    setIsResolving(true);
    try {
      const result = await resolveAiMutationConfirmation(confirmation.id, decision);
      onResolved(result.confirmation, result.message);
      if (decision === "confirm") toast.success(result.message);
      else toast.info(result.message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Không thể xử lý yêu cầu xác nhận.");
    } finally {
      setIsResolving(false);
    }
  }

  const isDelete = confirmation.action === "delete";
  const retired = confirmation.resource !== "dashboard";
  const isExpired = confirmation.status === "pending" && new Date(confirmation.expiresAt) <= new Date();
  const displayedStatus = isExpired ? "expired" : confirmation.status;
  const pending = !retired && displayedStatus === "pending";

  return (
    <div className={`mt-3 rounded-lg border p-3 ${isDelete ? "border-red-200 bg-red-50/70 dark:border-red-900 dark:bg-red-950/20" : "border-brand-200 bg-brand-50/70 dark:border-brand-800 dark:bg-brand-950/20"}`}>
      <div className="flex items-start gap-2">
        <span className={`mt-0.5 ${isDelete ? "text-red-600" : "text-brand-700 dark:text-brand-300"}`}>
          {isDelete ? <AlertTriangle className="h-4 w-4" aria-hidden="true" /> : <ShieldCheck className="h-4 w-4" aria-hidden="true" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              {ACTION_LABELS[confirmation.action]} {RESOURCE_LABELS[confirmation.resource]}
            </span>
            <span className="rounded-md bg-white/80 px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">
              {retired ? "Chức năng đã ngừng" : STATUS_LABELS[displayedStatus]}
            </span>
          </div>
          <p className="mt-1 text-xs leading-5 text-zinc-700 dark:text-zinc-300">{confirmation.summary}</p>
          {pending && (
            <p className="mt-1 text-[10px] text-zinc-500">
              Hết hạn lúc {new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit" }).format(new Date(confirmation.expiresAt))}
            </p>
          )}
        </div>
      </div>

      {pending && (
        <div className={`mt-3 flex gap-2 ${compact ? "justify-stretch" : "justify-end"}`}>
          <button
            type="button"
            disabled={isResolving}
            onClick={() => void resolve("cancel")}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Hủy
          </button>
          <button
            type="button"
            disabled={isResolving}
            onClick={() => void resolve("confirm")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition focus:outline-none focus:ring-2 focus:ring-offset-1 disabled:opacity-50 ${isDelete ? "bg-red-600 hover:bg-red-700 focus:ring-red-500" : "bg-brand-600 hover:bg-brand-700 focus:ring-brand-500"}`}
          >
            {isResolving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Check className="h-3.5 w-3.5" aria-hidden="true" />}
            Xác nhận
          </button>
        </div>
      )}
    </div>
  );
}
