"use client";

import { useState } from "react";
import { AlertTriangle, Clock, X } from "lucide-react";

export interface TaskNoteModalProps {
  isOpen: boolean;
  type: "WAITING_DOCS" | "STUCK";
  onClose: () => void;
  onSubmit: (note: string) => void;
  pending?: boolean;
}

export function TaskNoteModal({
  isOpen,
  type,
  onClose,
  onSubmit,
  pending = false,
}: TaskNoteModalProps) {
  const [note, setNote] = useState("");

  if (!isOpen) return null;

  const isWait = type === "WAITING_DOCS";
  const title = isWait ? "Chờ chứng từ / tài liệu từ khách hàng" : "Báo cáo vướng mắc";
  const label = isWait ? "Danh sách chứng từ còn thiếu *" : "Mô tả chi tiết vướng mắc *";
  const placeholder = isWait
    ? "Ví dụ: Hóa đơn đầu ra tháng 06/2026, Sao kê ngân hàng VCB quý 2..."
    : "Ví dụ: Lệch số liệu bảng cân đối phát sinh, lỗi chữ ký số Token USB...";

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = note.trim();
    if (!trimmed) return;
    onSubmit(trimmed);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
      <div className="w-full max-w-md bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div
              className={`p-2 rounded-lg ${
                isWait
                  ? "bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400"
                  : "bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400"
              }`}
            >
              {isWait ? <Clock className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
            </div>
            <div>
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">{title}</h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {isWait
                  ? "Ghi nhận chứng từ thiếu để đối soát và nhắc nhở khách hàng."
                  : "Ghi nhận lý do để leo thang xử lý và thông báo quản lý."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="rounded-lg p-1.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
              {label}
            </label>
            <textarea
              autoFocus
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              required
              placeholder={placeholder}
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-3 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={pending}
              className="rounded-lg px-3.5 py-2 text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={pending || !note.trim()}
              className={`rounded-lg px-4 py-2 text-xs font-semibold text-white  transition-colors disabled:opacity-50 ${
                isWait
                  ? "bg-amber-500 hover:bg-amber-600"
                  : "bg-red-500 hover:bg-red-600"
              }`}
            >
              {pending ? "Đang lưu..." : "Xác nhận"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
