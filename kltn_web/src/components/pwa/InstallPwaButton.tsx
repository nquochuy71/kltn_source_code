"use client";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { usePwaInstall } from "@/hooks/use-pwa-install";
export function InstallPwaButton() {
  const install = usePwaInstall();
  if (!install.isInstallable) return null;
  return <button type="button" disabled={install.busy} aria-label="Cài đặt KLTN ERP trên máy tính" title="Cài KLTN ERP thành ứng dụng có cửa sổ riêng" onClick={() => void install.promptInstall().catch(() => toast.error("Không thể mở hộp thoại cài đặt. Hãy thử từ menu trình duyệt."))} className="inline-flex h-9 items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 text-xs font-semibold text-brand-700 hover:bg-brand-100 focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-400"><Download size={16} /><span className="hidden lg:inline">Cài đặt Desktop</span></button>;
}
