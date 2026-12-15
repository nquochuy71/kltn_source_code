"use client";

import { Download, FileSpreadsheet, FileText } from "lucide-react";
import type { AiArtifact } from "../schema";
import { AI_EXPORT_LABELS } from "../export-format";

type Props = {
  artifact: AiArtifact;
  compact?: boolean;
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function AiArtifactCard({ artifact, compact = false }: Props) {
  const label = AI_EXPORT_LABELS[artifact.format];
  const Icon = artifact.format === "xlsx" ? FileSpreadsheet : FileText;
  return (
    <a
      href={artifact.downloadUrl}
      download={artifact.name}
      className={`mt-3 flex min-w-0 items-center gap-3 rounded-lg border border-brand-200 bg-white text-left transition hover:border-brand-400 hover:bg-brand-50 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-brand-900 dark:bg-zinc-950 dark:hover:bg-brand-950/30 ${
        compact ? "p-2.5" : "p-3"
      }`}
      aria-label={`Tải tệp ${label} ${artifact.name}`}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100" title={artifact.name}>
          {artifact.name}
        </span>
        <span className="mt-0.5 block text-[11px] text-zinc-500">
          {label} · {formatFileSize(artifact.size)}
        </span>
      </span>
      <Download className="h-4 w-4 shrink-0 text-brand-700 dark:text-brand-300" aria-hidden="true" />
    </a>
  );
}

