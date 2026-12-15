"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, CheckCircle, X, Loader2 } from "lucide-react";
import { markStuckAction, resolveStuckAction } from "../actions";
import { toast } from "sonner";

interface StuckModalProps {
  isOpen: boolean;
  taskId: string | null;
  taskTitle?: string;
  mode: "MARK_STUCK" | "RESOLVE_STUCK";
  onClose: () => void;
  onSuccess: () => void;
}

export function StuckModal({
  isOpen,
  taskId,
  taskTitle,
  mode,
  onClose,
  onSuccess,
}: StuckModalProps) {
  const [note, setNote] = useState("");
  const [pending, startTransition] = useTransition();

  if (!isOpen || !taskId) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) {
      toast.error("Vui lòng nhập nội dung mô tả.");
      return;
    }

    startTransition(async () => {
      if (mode === "MARK_STUCK") {
        const res = await markStuckAction(taskId, note.trim());
        if (res.success) {
          toast.success("Đã gửi báo cáo vướng mắc và gửi thông báo leo thang.");
          setNote("");
          onSuccess();
          onClose();
        } else {
          toast.error(res.error || "Không thể báo vướng mắc");
        }
      } else {
        const res = await resolveStuckAction(taskId, note.trim());
        if (res.success) {
          toast.success("Đã ghi nhận hướng xử lý và gỡ vướng mắc thành công!");
          setNote("");
          onSuccess();
          onClose();
        } else {
          toast.error(res.error || "Không thể giải quyết vướng mắc");
        }
      }
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-200">
      <div className="w-full max-w-md bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3 mb-4">
          <div className="flex items-center gap-2">
            {mode === "MARK_STUCK" ? (
              <div className="p-2 rounded-lg bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
            ) : (
              <div className="p-2 rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400">
                <CheckCircle className="h-5 w-5" />
              </div>
            )}
            <div>
              <h3 className="font-bold text-base text-zinc-900 dark:text-zinc-100">
                {mode === "MARK_STUCK" ? "Báo cáo Vướng mắc" : "Giải quyết Vướng mắc"}
              </h3>
              <p className="text-xs text-zinc-500 line-clamp-1">{taskTitle}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={pending}
            className="p-1 rounded-lg text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
              {mode === "MARK_STUCK"
                ? "Mô tả điểm nghẽn / Lý do bị vướng *"
                : "Ghi chú hướng xử lý & Giải pháp *"
              }
            </label>
            <textarea
              required
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                mode === "MARK_STUCK"
                  ? "Ví dụ: Khách hàng chưa phản hồi thông tin cấu hình Server, cần sự hỗ trợ từ Trưởng phòng..."
                  : "Ví dụ: Đã liên hệ trực tiếp Giám đốc CNTT phía khách hàng và chốt phương án..."
              }
              className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-zinc-100 dark:border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              disabled={pending}
              className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              Hủy bỏ
            </button>
            <button
              type="submit"
              disabled={pending}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs font-semibold  transition-all disabled:opacity-50 ${
                mode === "MARK_STUCK"
                  ? "bg-red-600 hover:bg-red-700 "
                  : "bg-emerald-600 hover:bg-emerald-700 "
              }`}
            >
              {pending ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Đang gửi...</span>
                </>
              ) : (
                <span>{mode === "MARK_STUCK" ? "Gửi báo cáo" : "Xác nhận giải quyết"}</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
