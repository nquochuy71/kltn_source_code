"use client";

import { Download, ExternalLink } from "lucide-react";
import { erpButtonClass } from "./erp-button";

export function PdfPreview({ url, filename, title }: { url: string; filename: string; title: string }) {
  return <div className="flex h-full min-h-0 flex-col">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950">
      <span className="text-sm font-semibold">{title}</span>
      <div className="flex items-center gap-2">
        <a href={url} download={filename} className={erpButtonClass("secondary", "sm")}><Download className="h-3.5 w-3.5" />Tải PDF</a>
        <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Mở PDF trong tab mới để xem hoặc in" title="Mở PDF trong tab mới để xem hoặc in" className={erpButtonClass("secondary", "sm")}><ExternalLink className="h-3.5 w-3.5" /></a>
      </div>
    </div>
    <iframe src={`${url}#toolbar=1&navpanes=0&view=FitH`} title={title} className="min-h-[65dvh] w-full flex-1 border-0 bg-zinc-100 lg:min-h-0 dark:bg-zinc-900" />
  </div>;
}
