"use client";

import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { useToastAction } from "@/lib/use-action";
import { ConfirmButton } from "@/components/common/ConfirmButton";
import { deleteContractAction } from "./actions";

export function DeleteContractButton({ id, code }: { id: string; code: string | null }) {
  const router = useRouter();
  const { run } = useToastAction();
  return (
    <ConfirmButton
      title={`Xóa hợp đồng ${code || "(chưa đặt số)"}?`}
      description="Hợp đồng sẽ không còn hiển thị trong danh sách. Bạn có chắc chắn muốn xóa?"
      confirmLabel="Xóa"
      onConfirm={() => run(() => deleteContractAction(id), { success: "Đã xóa hợp đồng", onSuccess: () => router.refresh() })}
      className="inline-flex h-8 w-8 items-center justify-center rounded-[5px] text-red-600 transition-colors hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 dark:hover:bg-red-950/20"
    >
      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
    </ConfirmButton>
  );
}
