"use client";

import { useEffect, useState } from "react";
import { Loader2, FileWarning, Download } from "lucide-react";

export function ContractDocPreview({
  contractId,
  attachmentId,
  fileName,
  updatedAt,
  height = 750,
}: {
  contractId: string;
  attachmentId: string;
  fileName?: string;
  updatedAt?: number;
  height?: number;
}) {
  const downloadUrl = `/api/contract/${contractId}/doc?att=${attachmentId}&download=1`;
  const viewUrl = `/api/contract/${contractId}/doc?att=${attachmentId}`;

  const ext = (fileName?.split(".").pop() ?? "").toLowerCase();
  const isImage = ["png", "jpg", "jpeg", "webp"].includes(ext);
  const isPdf = ext === "pdf";
  const isWord = ["doc", "docx"].includes(ext);

  const currentKey = `${contractId}:${attachmentId}:${updatedAt ?? 0}:${isWord ? "word" : isPdf ? "pdf" : "other"}`;
  const [docState, setDocState] = useState<{
    key: string;
    url: string | null;
    error: string | null;
  }>({
    key: "",
    url: null,
    error: null,
  });

  const isCurrent = docState.key === currentKey;
  const previewUrl = isCurrent ? docState.url : null;
  const error = isCurrent ? docState.error : null;
  const loading = (isWord || isPdf) && !previewUrl && !error;

  useEffect(() => {
    if (!isWord && !isPdf) return;

    let objUrl: string | null = null;
    let active = true;

    async function fetchDocument() {
      try {
        const timeParam = updatedAt ? `&t=${updatedAt}` : `&t=${Date.now()}`;
        const targetUrl = isWord ? `${viewUrl}&format=pdf${timeParam}` : `${viewUrl}${timeParam}`;
        const res = await fetch(targetUrl);
        if (!res.ok) {
          const errText = await res.text().catch(() => "");
          throw new Error(errText || "Không thể tải tệp tin hoặc dựng bản xem trước.");
        }
        const blob = await res.blob();
        if (!active) return;
        objUrl = URL.createObjectURL(blob);
        setDocState({ key: currentKey, url: objUrl, error: null });
      } catch (err) {
        if (!active) return;
        setDocState({
          key: currentKey,
          url: null,
          error: err instanceof Error ? err.message : "Không thể hiển thị bản xem trước tài liệu.",
        });
      }
    }

    fetchDocument();

    return () => {
      active = false;
      if (objUrl) {
        URL.revokeObjectURL(objUrl);
      }
    };
  }, [viewUrl, isWord, isPdf, currentKey, updatedAt]);

  // 1. File ảnh: hiển thị trực tiếp
  if (isImage) {
    return (
      <div
        className="flex items-center justify-center overflow-auto rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 p-4"
        style={{ maxHeight: height }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={viewUrl}
          alt={fileName || "Ảnh tài liệu hợp đồng"}
          className="max-h-full max-w-full rounded-lg object-contain "
        />
      </div>
    );
  }

  // 2. Trạng thái lỗi (chưa cài công cụ, file lỗi hoặc không tải được)
  if (error) {
    return (
      <div
        className="flex flex-col items-center justify-center gap-3 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/60 dark:bg-amber-950/20 p-8 text-center"
        style={{ height }}
      >
        <FileWarning className="h-8 w-8 text-amber-500" />
        <div className="max-w-md text-sm font-medium text-amber-800 dark:text-amber-400">
          {error}
        </div>
        <a
          href={downloadUrl}
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/40 transition-colors "
        >
          <Download className="h-4 w-4" /> Tải file gốc về máy
        </a>
      </div>
    );
  }

  // 3. Trạng thái đang tải / convert PDF từ Word
  if (loading || !previewUrl) {
    return (
      <div
        className="flex flex-col items-center justify-center gap-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 text-zinc-500"
        style={{ height }}
      >
        <Loader2 className="h-7 w-7 animate-spin text-brand-500" />
        <div className="text-xs font-medium">
          {isWord ? "Đang dựng bản xem trước (PDF chuẩn Word)…" : "Đang tải tài liệu PDF…"}
        </div>
      </div>
    );
  }

  // 4. File PDF hoặc Word sau khi dựng PDF chuẩn: hiển thị qua iframe native browser
  return (
    <iframe
      src={previewUrl}
      title={fileName ? `Xem trước ${fileName}` : "Xem trước tài liệu hợp đồng"}
      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white "
      style={{ height }}
    />
  );
}

