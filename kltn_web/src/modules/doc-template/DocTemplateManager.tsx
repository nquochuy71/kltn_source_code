"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  FileText,
  History,
  RotateCcw,
  Search,
  Upload,
  Download,
  Info,
  Loader2,
  Check,
} from "lucide-react";
import { toast } from "sonner";
import type { TemplateVar } from "@/lib/doc-template/catalog";

export type TemplateVersionView = {
  fileName: string;
  uploadedAt: string;
  uploadedByName: string;
  size: number;
};

export type TemplateCardData = {
  key: string;
  label: string;
  desc: string;
  required: string[];
  vars: TemplateVar[];
  current: TemplateVersionView | null; // null = đang dùng mẫu gốc
  history: TemplateVersionView[];
};

type CheckResult = {
  ok: boolean;
  blocked: boolean;
  messages: string[];
  unknown: { tag: string; suggestion: string | null }[];
  missingRequired: string[];
  tagCount: number;
  fileName: string;
};

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

const fmtKb = (n: number) => `${Math.max(1, Math.round(n / 1024))}KB`;

function VarTable({ vars }: { vars: TemplateVar[] }) {
  const [q, setQ] = useState("");
  const [copied, setCopied] = useState<string | null>(null);

  const rows = useMemo(() => {
    const seen = new Set<string>();
    const uniq = vars.filter((v) => {
      const id = `${v.name}|${v.loop ?? ""}`;
      return seen.has(id) ? false : (seen.add(id), true);
    });
    const kw = q.trim().toLowerCase();
    return kw
      ? uniq.filter(
          (v) => v.name.toLowerCase().includes(kw) || v.label.toLowerCase().includes(kw)
        )
      : uniq;
  }, [vars, q]);

  const copy = (name: string) => {
    navigator.clipboard
      ?.writeText(`{{${name}}}`)
      .then(() => {
        setCopied(name);
        toast.success(`Đã sao chép: {{${name}}}`);
        setTimeout(() => setCopied(null), 1500);
      })
      .catch(() => {});
  };

  return (
    <div className="mt-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 p-3.5">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Tìm kiếm từ khóa biến…"
            className="h-8 w-64 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 pl-8 pr-2.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-brand-500"
          />
        </div>
        <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
          {rows.length} / {vars.length} từ khóa khả dụng
        </span>
      </div>

      <div className="max-h-72 overflow-y-auto rounded-lg border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-zinc-100/90 dark:bg-zinc-900/90 backdrop-blur-xs text-left text-zinc-600 dark:text-zinc-400 border-b border-zinc-200 dark:border-zinc-800">
            <tr>
              <th className="px-3 py-2 font-semibold">Từ khóa trong mẫu</th>
              <th className="px-3 py-2 font-semibold">Dữ liệu hệ thống tự điền</th>
              <th className="px-3 py-2 text-right">Sao chép</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60 font-sans">
            {rows.map((v) => (
              <tr key={`${v.name}|${v.loop ?? ""}`} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40 transition-colors">
                <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] font-medium text-brand-700 dark:text-brand-400">
                  {`{{${v.name}}}`}
                  {v.loop && (
                    <span className="ml-1.5 rounded-md bg-amber-100 dark:bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-sans text-amber-800 dark:text-amber-400">
                      trong {`{{#${v.loop}}}`}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 text-zinc-700 dark:text-zinc-300">{v.label}</td>
                <td className="px-3 py-2 text-right">
                  <button
                    type="button"
                    onClick={() => copy(v.name)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 hover:text-brand-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                    title="Chép từ khóa"
                  >
                    {copied === v.name ? (
                      <Check className="h-3.5 w-3.5 text-green-600 dark:text-green-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={3} className="px-3 py-4 text-center text-zinc-400 text-xs">
                  Không tìm thấy từ khóa nào phù hợp
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TemplateCard({ t }: { t: TemplateCardData }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showVars, setShowVars] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const call = async (path: string, init?: RequestInit) => {
    const res = await fetch(`/api/doc-templates/${t.key}${path}`, init);
    const data = await res.json().catch(() => ({}));
    return { res, data } as { res: Response; data: Record<string, unknown> };
  };

  const onPick = async (f: File) => {
    setFile(f);
    setCheck(null);
    setErr(null);
    setBusy("Đang phân tích và kiểm tra tệp Word…");
    const fd = new FormData();
    fd.append("file", f);
    const { res, data } = await call("?dryRun=1", { method: "POST", body: fd });
    setBusy(null);
    if (!res.ok && !("messages" in data)) {
      setErr((data.message as string) ?? "Không kiểm tra được tệp Word.");
      setFile(null);
      return;
    }
    setCheck(data as unknown as CheckResult);
  };

  const onSave = async () => {
    if (!file) return;
    setBusy("Đang lưu biểu mẫu mới…");
    setErr(null);
    const fd = new FormData();
    fd.append("file", file);
    const { res, data } = await call("", { method: "POST", body: fd });
    setBusy(null);
    if (!res.ok) {
      setErr((data.message as string) ?? "Lưu không thành công.");
      return;
    }
    toast.success(`Đã cập nhật biểu mẫu "${t.label}" thành công.`);
    setFile(null);
    setCheck(null);
    if (inputRef.current) inputRef.current.value = "";
    router.refresh();
  };

  const onRestore = async () => {
    if (!confirm(`Bạn có chắc chắn muốn khôi phục "${t.label}" về biểu mẫu gốc của hệ thống?`)) return;
    setBusy("Đang khôi phục về mẫu gốc…");
    await call("", { method: "DELETE" });
    setBusy(null);
    toast.success(`Đã khôi phục "${t.label}" về mẫu gốc mặc định.`);
    router.refresh();
  };

  const onRollback = async (i: number) => {
    setBusy("Đang quay lui phiên bản…");
    const { res, data } = await call(`?rollback=${i}`, { method: "POST" });
    setBusy(null);
    if (!res.ok) {
      setErr((data.message as string) ?? "Không thể quay lui phiên bản.");
      return;
    }
    toast.success("Đã quay lui phiên bản thành công.");
    setShowHistory(false);
    router.refresh();
  };

  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5  transition-all">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-xl">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2 text-base">
              <FileText className="h-4 w-4 text-brand-600 dark:text-brand-400 shrink-0" />
              {t.label}
            </h3>
            {t.current ? (
              <span className="rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-400">
                Đã tùy chỉnh
              </span>
            ) : (
              <span className="rounded-md bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 px-2 py-0.5 text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
                Mẫu gốc hệ thống
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{t.desc}</p>
          {t.current && (
            <p className="mt-2 text-[11px] text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5 font-mono">
              <span className="text-zinc-700 dark:text-zinc-300 font-semibold">{t.current.fileName}</span>
              <span>· {fmtKb(t.current.size)}</span>
              <span>· Cập nhật bởi {t.current.uploadedByName} ({fmtDate(t.current.uploadedAt)})</span>
            </p>
          )}
        </div>

        {/* Nút hành động */}
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/api/doc-templates/${t.key}`}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900 transition-colors shadow-2xs"
            title="Tải bản mẫu đang dùng về máy để chỉnh sửa"
          >
            <Download className="h-3.5 w-3.5 text-zinc-500" /> Mẫu đang dùng
          </a>
          <a
            href={`/api/doc-templates/${t.key}?variant=default`}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            title="Tải bản mẫu chuẩn ban đầu"
          >
            Mẫu gốc
          </a>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={!!busy}
            className="inline-flex items-center gap-1 rounded-lg bg-brand-500 hover:bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition-all disabled:opacity-50 cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" /> Tải lên mẫu mới
          </button>
          {t.current && (
            <button
              type="button"
              onClick={onRestore}
              disabled={!!busy}
              title="Khôi phục về mẫu mặc định ban đầu"
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30 dark:hover:text-red-400 transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Khôi phục
            </button>
          )}
          {t.history.length > 0 && (
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              disabled={!!busy}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                showHistory
                  ? "border-brand-500 bg-brand-50 dark:bg-brand-950/30 text-brand-600"
                  : "border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              }`}
            >
              <History className="h-3.5 w-3.5" /> Lịch sử ({t.history.length})
            </button>
          )}
          <input
            ref={inputRef}
            type="file"
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onPick(f);
            }}
          />
        </div>
      </div>

      {busy && (
        <div className="mt-3 flex items-center gap-2 rounded-lg bg-brand-50/60 dark:bg-brand-950/30 px-3 py-2 text-xs font-medium text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-900/50">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>{busy}</span>
        </div>
      )}

      {err && (
        <div className="mt-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
          <span>{err}</span>
        </div>
      )}

      {/* Lịch sử các phiên bản cũ để quay lui */}
      {showHistory && t.history.length > 0 && (
        <div className="mt-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 p-3.5 space-y-2">
          <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
            <History className="h-3.5 w-3.5 text-zinc-400" />
            Các phiên bản đã dùng trước đây (tối đa 5 bản lưu trữ)
          </p>
          <ul className="divide-y divide-zinc-200/60 dark:divide-zinc-800">
            {t.history.map((h, i) => (
              <li
                key={`${h.uploadedAt}-${i}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
              >
                <div className="font-mono text-zinc-700 dark:text-zinc-300 flex items-center gap-2">
                  <span className="font-semibold">{h.fileName}</span>
                  <span className="text-zinc-400">· {fmtKb(h.size)}</span>
                  <span className="text-zinc-400">· {h.uploadedByName}</span>
                  <span className="text-zinc-400">· {fmtDate(h.uploadedAt)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void onRollback(i)}
                  className="font-semibold text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
                  disabled={!!busy}
                >
                  Quay lại bản này
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Kết quả kiểm tra dry-run khi tải file mới lên */}
      {check && (
        <div
          className={`mt-3.5 rounded-lg border p-4 text-xs ${
            check.blocked
              ? "border-red-700 dark:border-red-900/60 dark:bg-red-950/30"
              : check.missingRequired.length
              ? "border-amber-700 dark:border-amber-900/60 dark:bg-amber-950/30"
              : "border-green-700  dark:border-green-900/60 dark:bg-green-950/30"
          }`}
        >
          <div className="flex items-center gap-2 font-semibold text-sm">
            {check.blocked ? (
              <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-green-600 dark:text-green-400 shrink-0" />
            )}
            <span
              className={
                check.blocked
                  ? "text-red-800 dark:text-red-300"
                  : check.missingRequired.length
                  ? "text-amber-800 dark:text-amber-300"
                  : "text-green-800 dark:text-green-300"
              }
            >
              {check.blocked
                ? "Tệp Word chưa dùng được — vui lòng sửa các lỗi bên dưới rồi tải lại"
                : check.missingRequired.length
                ? "Tệp hợp lệ, nhưng phát hiện thiếu từ khóa quan trọng"
                : `Tệp Word hợp lệ — hệ thống đã nhận diện ${check.tagCount} từ khóa`}
            </span>
          </div>

          {check.messages.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-zinc-700 dark:text-zinc-300">
              {check.messages.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          )}

          <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onSave}
              disabled={check.blocked || !!busy}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition-all cursor-pointer ${
                check.blocked
                  ? "bg-zinc-400 opacity-50 cursor-not-allowed"
                  : check.missingRequired.length
                  ? "bg-amber-600 hover:bg-amber-700"
                  : "bg-green-600 hover:bg-green-700"
              }`}
            >
              {check.missingRequired.length ? "Vẫn lưu mẫu này (đã hiểu cảnh báo)" : "Xác nhận lưu biểu mẫu mới"}
            </button>
            <button
              type="button"
              onClick={() => {
                setCheck(null);
                setFile(null);
                if (inputRef.current) inputRef.current.value = "";
              }}
              className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-white dark:hover:bg-zinc-800 transition-colors"
            >
              Hủy bỏ
            </button>
            <span className="font-mono text-[11px] text-zinc-400">{check.fileName}</span>
          </div>
        </div>
      )}

      {/* Tra cứu từ khóa biến */}
      <div className="mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setShowVars((v) => !v)}
          className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
        >
          {showVars ? "▲ Thu gọn bảng từ khóa" : `▼ Tra cứu danh sách từ khóa (${t.vars.length} biến)`}
        </button>
        <span className="text-[11px] text-zinc-400">Định dạng giữ chỗ: {"{{ten_bien}}"}</span>
      </div>

      {showVars && <VarTable vars={t.vars} />}
    </div>
  );
}

export function DocTemplateManager({ templates }: { templates: TemplateCardData[] }) {
  return (
    <div className="space-y-5">
      {/* Khung hướng dẫn quy tắc an toàn */}
      <div className="rounded-lg border border-amber-400 dark:border-amber-900/50 dark:bg-amber-950/20 p-4 text-xs text-amber-900 dark:text-amber-300 space-y-1.5 shadow-2xs">
        <div className="flex items-center gap-2 font-bold text-sm">
          <span>Quy tắc sửa mẫu Word</span>
        </div>
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            Bấm nút <b>&ldquo;Mẫu đang dùng&rdquo;</b> để tải file Word về máy — luôn chỉnh sửa trên file này, không tạo file trắng từ đầu.
          </li>
          <li>
            Chỉnh sửa câu chữ, điều khoản, phông chữ, bảng biểu, logo thoải mái. <b>BẮT BUỘC giữ nguyên các từ khóa trong dấu <code>{"{{ }}"}</code></b>.
          </li>
          <li>
            <b>Không đổi tên từ khóa và không tự bịa ra từ khóa mới</b> — hệ thống chỉ tự động điền các từ khóa có trong Bảng tra cứu bên dưới; từ khóa lạ sẽ bị in ra rỗng.
          </li>
          <li>
            Sau khi sửa xong, tải tệp lên lại để kiểm tra.
          </li>
        </ol>
      </div>

      <div className="space-y-4">
        {templates.map((t) => (
          <TemplateCard key={t.key} t={t} />
        ))}
      </div>
    </div>
  );
}
