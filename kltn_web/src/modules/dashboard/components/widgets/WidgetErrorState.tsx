import { AlertTriangle } from "lucide-react";

export function WidgetErrorState({ message, className = "h-40" }: { message?: string; className?: string }) {
  return (
    <div
      role="alert"
      className={`flex flex-col items-center justify-center gap-2 rounded-lg border border-rose-200 bg-rose-50/60 px-4 text-center text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/20 dark:text-rose-300 ${className}`}
    >
      <AlertTriangle className="h-4 w-4" aria-hidden="true" />
      <span>Không thể tải dữ liệu widget.</span>
      {message && <span className="max-w-xl text-[11px] text-rose-600 dark:text-rose-400">{message}</span>}
    </div>
  );
}
