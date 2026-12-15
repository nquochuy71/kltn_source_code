"use client";

import { useState, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Download,
  UploadCloud,
  FileText,
  Loader2,
  ExternalLink,
  X,
  Layers,
} from "lucide-react";
import { toast } from "sonner";
import { ContractDocList, type ContractDoc } from "./ContractDocList";
import { ContractDocPreview } from "./ContractDocPreview";
import { uploadContractFilesAction } from "./actions";
import {
  MAX_FILE_SIZE_MB,
  MAX_FILES_PER_BATCH,
  validateUploadBatch,
} from "@/lib/storage/constants";

export function ContractDocsPanel({
  contractId,
  docs,
  canDelete = false,
  protectManual = false,
}: {
  contractId: string;
  docs: ContractDoc[];
  canDelete?: boolean;
  protectManual?: boolean;
}) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isPending, startTransition] = useTransition();
  const [isDragging, setIsDragging] = useState(false);
  const [showUploadDrawer, setShowUploadDrawer] = useState(false);
  const [showDocListDrawer, setShowDocListDrawer] = useState(false);

  // Mặc định xem tài liệu mới nhất
  const [dangXem, setDangXem] = useState<string | null>(docs[0]?.id ?? null);

  // Nếu tài liệu đang xem bị xóa hoặc chưa chọn thì lấy doc đầu tiên
  const doc = docs.find((d) => d.id === dangXem) ?? docs[0] ?? null;

  async function handleFileUploads(files: File[]) {
    if (!files || files.length === 0) return;

    const validation = validateUploadBatch(files);
    if (!validation.valid) {
      toast.error(validation.error || "Tệp tin tải lên không hợp lệ.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    const validExts = new Set(["pdf", "doc", "docx", "png", "jpg", "jpeg"]);
    const invalid = files.find(
      (f) => !validExts.has((f.name.split(".").pop() ?? "").toLowerCase())
    );
    if (invalid) {
      toast.error(
        `Tệp "${invalid.name}" không hợp lệ. Chỉ chấp nhận .pdf, .doc, .docx, .png, .jpg, .jpeg`
      );
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    const fd = new FormData();
    files.forEach((file) => {
      fd.append("files", file);
    });

    startTransition(async () => {
      const res = await uploadContractFilesAction(contractId, fd);
      if (!res.ok) {
        toast.error(res.error || "Tải lên tệp thất bại");
        return;
      }

      toast.success(
        files.length > 1
          ? `Đã tải lên ${files.length} tệp thành công`
          : `Đã tải lên tệp "${files[0].name}" thành công`
      );

      if (res.data?.latestAttachmentId) {
        setDangXem(res.data.latestAttachmentId);
      }
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      setShowUploadDrawer(false);
      router.refresh();
    });
  }

  // 1. TRƯỜNG HỢP CHƯA CÓ FILE NÀO (EMPTY STATE)
  if (docs.length === 0) {
    return (
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 shadow-xs flex flex-col justify-between min-h-[620px] space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3.5">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-brand-500" />
            <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
              Tài liệu hợp đồng
            </h3>
          </div>
          <span className="rounded-full bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
            Chưa có file
          </span>
        </div>

        {/* Center Empty State illustration */}
        <div className="flex flex-col items-center justify-center text-center space-y-4 my-auto py-6">
          <div className="relative">
            <div className="h-16 w-16 rounded-2xl bg-brand-50 dark:bg-brand-950/40 border border-brand-200 dark:border-brand-900/50 flex items-center justify-center text-brand-600 dark:text-brand-400 shadow-2xs">
              <FileText className="h-8 w-8" />
            </div>
            <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-amber-500 text-white text-[10px] font-bold ring-2 ring-white dark:ring-zinc-950">
              !
            </span>
          </div>

          {/* Guideline Steps Box */}
          <div className="w-full max-w-md rounded-xl border border-brand-100 dark:border-brand-900/40 bg-brand-50/40 dark:bg-brand-950/20 p-4 text-left space-y-2.5 shadow-2xs">
            <div className="text-xs font-bold uppercase tracking-wider text-brand-800 dark:text-brand-300 flex items-center gap-1.5">
              <span>Hướng dẫn tạo file hợp đồng:</span>
            </div>
            <ul className="space-y-2 text-xs text-zinc-700 dark:text-zinc-300">
              <li className="flex items-start gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-100 dark:bg-brand-900/60 font-mono font-bold text-[11px] text-brand-700 dark:text-brand-300">
                  1
                </span>
                <span>
                  Kiểm tra và điền đầy đủ thông tin khách hàng, điều khoản &amp; danh mục dịch vụ ở <strong>form bên trái</strong>.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-100 dark:bg-brand-900/60 font-mono font-bold text-[11px] text-brand-700 dark:text-brand-300">
                  2
                </span>
                <span>
                  Bấm nút <strong>&quot;Lưu và xuất file .docx mẫu&quot;</strong> ở góc dưới form để hệ thống tự động sinh tài liệu và hiển thị bản xem trước tại đây.
                </span>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Upload Dropzone for Signed Paper Scans */}
        <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800">
          <div className="text-[11px] font-semibold text-zinc-400 mb-2 uppercase tracking-wider text-center">
            — Hoặc tải lên bản scan đã ký (PDF / DOCX / Ảnh) —
          </div>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const droppedFiles = Array.from(e.dataTransfer.files ?? []);
              if (droppedFiles.length > 0) handleFileUploads(droppedFiles);
            }}
            className={`relative flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-4 transition-all ${
              isDragging
                ? "border-brand-500 bg-brand-50/50 dark:border-brand-500 dark:bg-brand-950/20"
                : "border-zinc-200 bg-zinc-50/50 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/30 dark:hover:bg-zinc-900/50"
            } ${isPending ? "pointer-events-none opacity-60" : ""}`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
              className="hidden"
              disabled={isPending}
              onChange={(e) => {
                const selectedFiles = Array.from(e.target.files ?? []);
                if (selectedFiles.length > 0) handleFileUploads(selectedFiles);
              }}
            />

            <div className="flex flex-wrap items-center justify-center gap-2 text-center text-xs">
              {isPending ? (
                <div className="flex items-center gap-2 text-brand-600 dark:text-brand-400 font-semibold py-1">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Đang tải tệp lên hệ thống…</span>
                </div>
              ) : (
                <>
                  <UploadCloud className="h-4 w-4 text-brand-500 dark:text-brand-400" />
                  <span className="text-zinc-600 dark:text-zinc-400">
                    Kéo thả file scan HĐ / phụ lục vào đây, hoặc
                  </span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="font-semibold text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
                  >
                    chọn file từ máy tính
                  </button>
                  <span className="text-[11px] text-zinc-400 block w-full mt-0.5">
                    (Tối đa {MAX_FILES_PER_BATCH} file/lần, {MAX_FILE_SIZE_MB}MB mỗi file)
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. TRƯỜNG HỢP ĐÃ CÓ FILE (DOCUMENT VIEWER PANE)
  return (
    <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-xs overflow-hidden flex flex-col">
      {/* 2.1. Top Header Toolbar */}
      <div className="flex flex-wrap items-center justify-end gap-2.5 p-3.5 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50">
        {/* Action Buttons */}
        <div className="flex items-center gap-1.5 shrink-0 text-xs">
          {doc && (
            <>
              <a
                href={`/api/contract/${contractId}/doc?att=${doc.id}${
                  /\.docx?$/i.test(doc.originalName) ? "&format=pdf" : ""
                }`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors shadow-2xs"
                title="Mở toàn màn hình trong tab mới để xem hoặc in ấn"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Mở tab</span>
              </a>

              {/\.docx?$/i.test(doc.originalName) ? (
                <a
                  href={`/api/contract/${contractId}/doc?att=${doc.id}&download=1`}
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 dark:border-blue-900/50 bg-blue-50/60 dark:bg-blue-950/30 px-2 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/50 transition-colors shadow-2xs"
                  title="Tải tệp Word (.docx)"
                >
                  <Download className="h-3.5 w-3.5" /> Word
                </a>
              ) : (
                <a
                  href={`/api/contract/${contractId}/doc?att=${doc.id}&download=1`}
                  className="inline-flex items-center gap-1 rounded-lg border border-brand-200 dark:border-brand-900/50 bg-brand-50/50 dark:bg-brand-950/30 px-2.5 py-1.5 text-xs font-semibold text-brand-700 dark:text-brand-300 hover:bg-brand-100 dark:hover:bg-brand-950/50 transition-colors shadow-2xs"
                >
                  <Download className="h-3.5 w-3.5" /> Tải về
                </a>
              )}
            </>
          )}

          {/* Toggle Upload button */}
          <button
            type="button"
            onClick={() => setShowUploadDrawer((prev) => !prev)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors shadow-2xs cursor-pointer ${
              showUploadDrawer
                ? "border-brand-500 bg-brand-50 text-brand-700 dark:border-brand-600 dark:bg-brand-950/40 dark:text-brand-300"
                : "border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
            }`}
            title="Tải lên tệp scan hợp đồng đã ký"
          >
            <UploadCloud className="h-3.5 w-3.5 text-brand-500" />
            <span className="hidden sm:inline">Tải tệp</span>
          </button>

          {/* Toggle File List Drawer button */}
          <button
            type="button"
            onClick={() => setShowDocListDrawer((prev) => !prev)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors shadow-2xs cursor-pointer ${
              showDocListDrawer
                ? "border-zinc-400 bg-zinc-100 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                : "border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
            }`}
            title="Quản lý danh sách tài liệu đính kèm"
          >
            <Layers className="h-3.5 w-3.5" />
            <span className="text-[10px] font-mono">({docs.length})</span>
          </button>
        </div>
      </div>

      {/* 2.3. Collapsible Upload Drawer */}
      {showUploadDrawer && (
        <div className="p-3 border-b border-zinc-200 dark:border-zinc-800 bg-brand-50/20 dark:bg-brand-950/10">
          <div className="flex items-center justify-between pb-2">
            <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
              <UploadCloud className="h-3.5 w-3.5 text-brand-500" />
              Tải lên tài liệu ký tay / bản scan bổ sung
            </span>
            <button
              type="button"
              onClick={() => setShowUploadDrawer(false)}
              className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 p-1"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const droppedFiles = Array.from(e.dataTransfer.files ?? []);
              if (droppedFiles.length > 0) handleFileUploads(droppedFiles);
            }}
            className={`relative flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-3.5 transition-all ${
              isDragging
                ? "border-brand-500 bg-brand-50/50 dark:border-brand-500 dark:bg-brand-950/20"
                : "border-zinc-200 bg-white hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60 dark:hover:bg-zinc-900"
            } ${isPending ? "pointer-events-none opacity-60" : ""}`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
              className="hidden"
              disabled={isPending}
              onChange={(e) => {
                const selectedFiles = Array.from(e.target.files ?? []);
                if (selectedFiles.length > 0) handleFileUploads(selectedFiles);
              }}
            />

            <div className="flex flex-wrap items-center justify-center gap-2 text-center text-xs">
              {isPending ? (
                <div className="flex items-center gap-2 text-brand-600 dark:text-brand-400 font-semibold py-1">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Đang tải tệp lên hệ thống…</span>
                </div>
              ) : (
                <>
                  <UploadCloud className="h-4 w-4 text-brand-500 dark:text-brand-400" />
                  <span className="text-zinc-600 dark:text-zinc-400">
                    Kéo thả file vào đây, hoặc
                  </span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="font-semibold text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
                  >
                    chọn file từ máy tính
                  </button>
                  <span className="text-[11px] text-zinc-400 block w-full mt-0.5">
                    (.pdf, .docx, .doc, .png, .jpg — tối đa {MAX_FILES_PER_BATCH} file/lần, {MAX_FILE_SIZE_MB}MB mỗi file)
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2.4. Collapsible Document List Drawer */}
      {showDocListDrawer && (
        <div className="p-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40">
          <div className="flex items-center justify-between pb-2">
            <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-zinc-500" />
              Tất cả tài liệu hợp đồng ({docs.length})
            </span>
            <button
              type="button"
              onClick={() => setShowDocListDrawer(false)}
              className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 p-1"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <ContractDocList
            contractId={contractId}
            docs={docs}
            canDelete={canDelete && !(protectManual && doc.manualUpload)}
            dangXem={doc?.id ?? null}
            onXem={(id) => {
              setDangXem(id);
              setShowDocListDrawer(false);
            }}
          />
        </div>
      )}

      {/* 2.5. Main Preview Area */}
      {doc && (
        <div className="p-2 sm:p-3 flex-1 min-h-[640px] bg-zinc-100/50 dark:bg-zinc-900/30">
          <ContractDocPreview
            contractId={contractId}
            attachmentId={doc.id}
            fileName={doc.originalName}
            updatedAt={doc.updatedAt}
            height={720}
          />
        </div>
      )}
    </div>
  );
}
