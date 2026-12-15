"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";

type PreviewStatus = "loading" | "success" | "error";

const MAX_PREVIEW_ROWS = 500;
const MAX_PREVIEW_COLUMNS = 100;

async function fetchAttachment(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error("Không thể tải nội dung tệp để xem trước.");
  }
  return response;
}

function PreviewState({
  status,
  onRetry,
}: {
  status: Exclude<PreviewStatus, "success">;
  onRetry: () => void;
}) {
  if (status === "loading") {
    return (
      <div className="flex min-h-64 flex-col items-center justify-center text-center">
        <Loader2 className="h-7 w-7 animate-spin text-brand-500" aria-hidden="true" />
        <p className="mt-3 text-sm font-semibold text-zinc-700 dark:text-zinc-200">Đang dựng bản xem trước</p>
        <p className="mt-1 text-xs text-zinc-500">Thời gian xử lý phụ thuộc vào kích thước tệp.</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-64 flex-col items-center justify-center px-6 text-center">
      <AlertCircle className="h-7 w-7 text-red-500" aria-hidden="true" />
      <p className="mt-3 text-sm font-semibold text-zinc-800 dark:text-zinc-100">Không thể xem trước tệp</p>
      <p className="mt-1 max-w-sm text-xs leading-5 text-zinc-500">
        Tệp có thể bị hỏng, được bảo vệ bằng mật khẩu hoặc sử dụng tính năng chưa được hỗ trợ.
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-900"
      >
        <RefreshCw className="h-4 w-4" aria-hidden="true" />
        Thử lại
      </button>
    </div>
  );
}

function DocxPreview({ url }: { url: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<PreviewStatus>("loading");
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const container = containerRef.current;
    if (container) container.replaceChildren();

    const render = async () => {
      try {
        const response = await fetchAttachment(url, controller.signal);
        const blob = await response.blob();
        const { renderAsync } = await import("docx-preview");
        if (!active || !containerRef.current) return;
        await renderAsync(blob, containerRef.current, undefined, {
          breakPages: true,
          ignoreHeight: false,
          ignoreWidth: false,
          renderHeaders: true,
          renderFooters: true,
          renderFootnotes: true,
          useBase64URL: true,
        });
        if (active) setStatus("success");
      } catch (error) {
        if (active && !(error instanceof DOMException && error.name === "AbortError")) {
          setStatus("error");
        }
      }
    };

    void render();
    return () => {
      active = false;
      controller.abort();
      if (container) container.replaceChildren();
    };
  }, [url, retryKey]);

  const retry = () => {
    setStatus("loading");
    setRetryKey((value) => value + 1);
  };

  return (
    <div className="min-h-full">
      {status !== "success" && <PreviewState status={status} onRetry={retry} />}
      <div
        ref={containerRef}
        className={status === "success" ? "min-w-fit [&_.docx-wrapper]:!bg-transparent [&_.docx-wrapper]:!p-0" : "hidden"}
      />
    </div>
  );
}

type SpreadsheetSheet = {
  name: string;
  rows: string[][];
  truncated: boolean;
};

function SpreadsheetPreview({ url }: { url: string }) {
  const [status, setStatus] = useState<PreviewStatus>("loading");
  const [retryKey, setRetryKey] = useState(0);
  const [sheets, setSheets] = useState<SpreadsheetSheet[]>([]);
  const [activeSheetIndex, setActiveSheetIndex] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const parse = async () => {
      try {
        const response = await fetchAttachment(url, controller.signal);
        const data = await response.arrayBuffer();
        const XLSX = await import("xlsx");
        const workbook = XLSX.read(data, { type: "array", cellDates: true });
        const parsedSheets = workbook.SheetNames.map((name) => {
          const rawRows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], {
            header: 1,
            raw: false,
            blankrows: false,
            defval: "",
          });
          const maxColumns = rawRows.reduce((maximum, row) => Math.max(maximum, row.length), 0);
          return {
            name,
            rows: rawRows
              .slice(0, MAX_PREVIEW_ROWS)
              .map((row) => row.slice(0, MAX_PREVIEW_COLUMNS).map((cell) => String(cell ?? ""))),
            truncated: rawRows.length > MAX_PREVIEW_ROWS || maxColumns > MAX_PREVIEW_COLUMNS,
          };
        });
        if (!active) return;
        setSheets(parsedSheets);
        setStatus("success");
      } catch (error) {
        if (active && !(error instanceof DOMException && error.name === "AbortError")) {
          setStatus("error");
        }
      }
    };

    void parse();
    return () => {
      active = false;
      controller.abort();
    };
  }, [url, retryKey]);

  const retry = () => {
    setStatus("loading");
    setSheets([]);
    setActiveSheetIndex(0);
    setRetryKey((value) => value + 1);
  };

  if (status !== "success") return <PreviewState status={status} onRetry={retry} />;

  const activeSheet = sheets[activeSheetIndex];
  if (!activeSheet) {
    return <p className="p-6 text-center text-sm text-zinc-500">Tệp không có dữ liệu để hiển thị.</p>;
  }

  return (
    <div className="min-h-full rounded-lg border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-950">
      {sheets.length > 1 && (
        <div className="flex gap-1 overflow-x-auto border-b border-zinc-200 p-2 dark:border-zinc-800" aria-label="Danh sách trang tính">
          {sheets.map((sheet, index) => (
            <button
              key={`${sheet.name}-${index}`}
              type="button"
              onClick={() => setActiveSheetIndex(index)}
              className={index === activeSheetIndex
                ? "shrink-0 rounded-lg bg-brand-500 px-3 py-1.5 text-xs font-semibold text-white"
                : "shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-900"}
            >
              {sheet.name}
            </button>
          ))}
        </div>
      )}
      {activeSheet.truncated && (
        <p className="border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
          Bản xem trước chỉ hiển thị tối đa {MAX_PREVIEW_ROWS} hàng và {MAX_PREVIEW_COLUMNS} cột.
        </p>
      )}
      <div className="overflow-auto">
        <table className="min-w-full border-collapse text-xs">
          <tbody>
            {activeSheet.rows.map((row, rowIndex) => (
              <tr key={rowIndex} className={rowIndex === 0 ? "bg-zinc-100 font-semibold dark:bg-zinc-900" : undefined}>
                <th className="sticky left-0 border border-zinc-200 bg-zinc-100 px-2 py-1.5 text-right font-medium text-zinc-400 dark:border-zinc-800 dark:bg-zinc-900">
                  {rowIndex + 1}
                </th>
                {row.map((cell, columnIndex) => (
                  <td key={columnIndex} className="max-w-64 whitespace-nowrap border border-zinc-200 px-2 py-1.5 text-zinc-700 dark:border-zinc-800 dark:text-zinc-200">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function OfficeAttachmentPreview({
  url,
  kind,
}: {
  url: string;
  kind: "docx" | "spreadsheet";
}) {
  return kind === "docx" ? <DocxPreview url={url} /> : <SpreadsheetPreview url={url} />;
}
