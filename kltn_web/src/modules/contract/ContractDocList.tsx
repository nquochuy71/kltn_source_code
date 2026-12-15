"use client";

import { useRouter } from "next/navigation";
import { Trash2, FileText, Image as ImageIcon } from "lucide-react";
import { useToastAction } from "@/lib/use-action";
import { ConfirmButton } from "@/components/common/ConfirmButton";
import { deleteContractFileAction } from "./actions";
import { hasSignedContractFileName } from "./document-nature";

export type ContractDoc = {
  id: string;
  originalName: string;
  dateLabel: string;
  manualUpload: boolean;
  updatedAt?: number;
};

function getFileFormatBadge(fileName: string) {
  const ext = (fileName.split(".").pop() ?? "").toLowerCase();
  if (ext === "pdf") {
    return {
      label: "PDF",
      cls: "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400 border-red-200 dark:border-red-900/50",
      icon: FileText,
      iconCls: "text-red-500",
    };
  }
  if (["doc", "docx"].includes(ext)) {
    return {
      label: "Word",
      cls: "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400 border-blue-200 dark:border-blue-900/50",
      icon: FileText,
      iconCls: "text-blue-500",
    };
  }
  if (["png", "jpg", "jpeg", "webp"].includes(ext)) {
    return {
      label: "Ảnh",
      cls: "bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-400 border-purple-200 dark:border-purple-900/50",
      icon: ImageIcon,
      iconCls: "text-purple-500",
    };
  }
  return {
    label: ext.toUpperCase() || "File",
    cls: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700",
    icon: FileText,
    iconCls: "text-zinc-500",
  };
}

export function getDocumentNatureBadge(doc: { originalName: string; manualUpload: boolean }) {
  if (!doc.manualUpload) {
    return {
      label: "Mẫu hệ thống",
      shortLabel: "Mẫu",
      cls: "bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-400 border-sky-200 dark:border-sky-900/50",
    };
  }

  const name = doc.originalName.toLowerCase();

  // 1. Nhận diện Bản ký / Scan
  if (hasSignedContractFileName(name)) {
    return {
      label: "Bản ký",
      shortLabel: "Bản ký",
      cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/50",
    };
  }

  // 2. Nhận diện Phụ lục
  if (/(phu[-_\s]?luc|addendum|[-_]pl(\b|\d)|pl[-_])/.test(name)) {
    return {
      label: "Phụ lục",
      shortLabel: "Phụ lục",
      cls: "bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-400 border-purple-200 dark:border-purple-900/50",
    };
  }

  // 3. Nhận diện Bản thảo / Chưa ký
  if (/(draft|nhap|chua[-_\s]?ky|ban[-_\s]?thao)/.test(name)) {
    return {
      label: "Bản thảo",
      shortLabel: "Bản thảo",
      cls: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border-amber-200 dark:border-amber-900/50",
    };
  }

  // 4. Mặc định trung tính & an toàn: Tệp đính kèm
  return {
    label: "Đính kèm",
    shortLabel: "Đính kèm",
    cls: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700",
  };
}

export function ContractDocList({
  contractId,
  docs,
  canDelete = false,
  dangXem,
  onXem,
}: {
  contractId: string;
  docs: ContractDoc[];
  canDelete?: boolean;
  dangXem?: string | null;
  onXem?: (attachmentId: string) => void;
}) {
  const { run } = useToastAction();
  const router = useRouter();

  if (docs.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800 p-4 text-center">
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Chưa có tài liệu đính kèm nào. Bạn có thể xuất file Word mẫu hoặc kéo thả file scan đã ký bên dưới.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <ul className="space-y-1.5 text-sm">
        {docs.map((a, idx) => {
          const isSelected = dangXem === a.id;
          const format = getFileFormatBadge(a.originalName);
          const nature = getDocumentNatureBadge(a);
          const Icon = format.icon;

          return (
            <li
              key={a.id}
              onClick={() => onXem?.(a.id)}
              className={`group flex items-center justify-between gap-3 p-2.5 rounded-lg border cursor-pointer transition-all ${
                isSelected
                  ? "border-brand-500 bg-brand-50/60 dark:border-brand-500/70 dark:bg-brand-950/30 "
                  : "border-zinc-200/80 bg-zinc-50/50 hover:bg-zinc-100/70 dark:border-zinc-800 dark:bg-zinc-900/30 dark:hover:bg-zinc-900/60"
              }`}
            >
              <div
                role={onXem ? "button" : undefined}
                tabIndex={onXem ? 0 : undefined}
                aria-label={onXem ? `Xem trước ${a.originalName}` : undefined}
                aria-pressed={onXem ? isSelected : undefined}
                onKeyDown={(event) => {
                  if (onXem && (event.key === "Enter" || event.key === " ")) {
                    event.preventDefault();
                    onXem(a.id);
                  }
                }}
                className="flex items-center gap-2.5 truncate min-w-0 flex-1 rounded focus-visible:outline-brand-500"
              >
                {/* Số thứ tự + Icon */}
                <span className="text-[11px] font-mono text-zinc-400 w-4 shrink-0 text-center">
                  {idx + 1}
                </span>

                <div className={`p-1.5 rounded-lg border shrink-0 ${format.cls}`}>
                  <Icon className={`h-4 w-4 ${format.iconCls}`} />
                </div>

                {/* Tên file */}
                <div className="truncate min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`truncate font-semibold text-xs md:text-sm ${
                        isSelected
                          ? "text-brand-900 dark:text-brand-200"
                          : "text-zinc-800 dark:text-zinc-200 group-hover:text-brand-600 transition-colors"
                      }`}
                    >
                      {a.originalName}
                    </span>
                  </div>
                </div>

                {/* Badges nguồn gốc chuẩn hóa */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase border ${nature.cls}`}
                  >
                    {nature.label}
                  </span>

                  <span className="text-[10px] text-zinc-400 font-mono hidden md:inline">
                    {a.dateLabel}
                  </span>
                </div>
              </div>

              {canDelete && (
                <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                  <ConfirmButton
                    title="Xóa tài liệu này?"
                    description={`Bạn có chắc chắn muốn xóa "${a.originalName}" khỏi hợp đồng không?`}
                    confirmLabel="Xóa tài liệu"
                    onConfirm={() =>
                      run(() => deleteContractFileAction(contractId, a.id), {
                        success: "Đã xóa tài liệu",
                        onSuccess: () => router.refresh(),
                      })
                    }
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30 dark:hover:text-red-400 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </ConfirmButton>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

