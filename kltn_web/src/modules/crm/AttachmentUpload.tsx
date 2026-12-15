"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { useToastAction } from "@/lib/use-action";
import { uploadAttachment } from "./customerActions";
import {
  MAX_FILES_PER_BATCH,
  MAX_FILE_SIZE_MB,
  MAX_FILE_SIZE_BYTES,
  formatBytes,
} from "@/lib/storage/constants";

export function AttachmentUpload({ customerId }: { customerId: string }) {
  const { run, pending } = useToastAction();
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedCount, setSelectedCount] = useState<number>(0);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    if (fileList.length === 0) {
      setSelectedCount(0);
      return;
    }

    if (fileList.length > MAX_FILES_PER_BATCH) {
      toast.error(
        `Chỉ được chọn tối đa ${MAX_FILES_PER_BATCH} tệp mỗi lần (bạn đã chọn ${fileList.length} tệp)`
      );
      if (inputRef.current) inputRef.current.value = "";
      setSelectedCount(0);
      return;
    }

    const oversized = fileList.find((f) => f.size > MAX_FILE_SIZE_BYTES);
    if (oversized) {
      toast.error(
        `Tệp "${oversized.name}" (${formatBytes(oversized.size)}) vượt quá dung lượng tối đa cho phép (${MAX_FILE_SIZE_MB}MB)`
      );
      if (inputRef.current) inputRef.current.value = "";
      setSelectedCount(0);
      return;
    }

    setSelectedCount(fileList.length);
  };

  return (
    <form
      ref={formRef}
      action={(fd) => {
        const fileList = Array.from(inputRef.current?.files ?? []);
        if (fileList.length === 0) {
          toast.error("Vui lòng chọn tệp tin cần tải lên");
          return;
        }

        if (fileList.length > MAX_FILES_PER_BATCH) {
          toast.error(`Chỉ được tải lên tối đa ${MAX_FILES_PER_BATCH} tệp mỗi lần`);
          return;
        }

        const oversized = fileList.find((f) => f.size > MAX_FILE_SIZE_BYTES);
        if (oversized) {
          toast.error(`Tệp "${oversized.name}" vượt quá dung lượng tối đa ${MAX_FILE_SIZE_MB}MB`);
          return;
        }

        run(() => uploadAttachment(customerId, fd), {
          success:
            fileList.length > 1
              ? `Đã tải lên ${fileList.length} tệp thành công`
              : "Đã tải tệp lên thành công",
          onSuccess: () => {
            formRef.current?.reset();
            setSelectedCount(0);
          },
        });
      }}
      className="flex flex-col gap-1.5"
    >
      <div className="flex items-center gap-2">
        <input
          ref={inputRef}
          name="files"
          type="file"
          multiple
          onChange={handleFileChange}
          required
          className="text-xs file:mr-2 file:rounded-lg file:border-0 file:bg-brand-50 dark:file:bg-brand-950/20 file:px-3 file:py-1.5 file:text-brand-600 dark:file:text-brand-400 file:font-semibold cursor-pointer"
        />
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-brand-500 hover:bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
        >
          {pending ? "Đang tải…" : "Tải lên"}
        </button>
      </div>
      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
        Giới hạn: Tối đa {MAX_FILES_PER_BATCH} tệp/lần, tối đa {MAX_FILE_SIZE_MB}MB/tệp.
        {selectedCount > 0 && (
          <span className="font-medium text-brand-600 dark:text-brand-400 ml-1">
            (Đã chọn {selectedCount} tệp)
          </span>
        )}
      </p>
    </form>
  );
}
