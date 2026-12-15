"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useConfirm } from "@/components/common/ConfirmProvider";
import { FilePlus2, RefreshCw, Ban, Trash2 } from "lucide-react";
import { renewContractAction, terminateContractAction, previewContractTerminationAction, deleteContractAction } from "./actions";

export function ContractActions({ id, status, docType = "HOP_DONG", addendumEligible = false, permissions = [] }: { id: string; customerId: string; status: string; docType?: string; addendumEligible?: boolean; permissions?: string[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const confirm = useConfirm();
  const dialog = useRef<HTMLDialogElement>(null);
  type Preview = NonNullable<Extract<Awaited<ReturnType<typeof previewContractTerminationAction>>, { ok: true }>["data"]>;
  const [preview, setPreview] = useState<Preview | null>(null);

  async function renew() {
    const ok = await confirm({
      title: "Gia hạn / Tái ký Hợp đồng",
      description: "Tạo bản nháp cho 12 tháng tiếp theo, kế thừa bảng phí cơ bản mới nhất và các dịch vụ bổ sung còn hiệu lực cuối kỳ. Hợp đồng hiện tại tiếp tục vận hành và chỉ đóng kỳ khi bản mới được kích hoạt. Nếu đã có bản nháp tái ký, hệ thống sẽ mở lại bản đó.",
      confirmLabel: "Tái ký",
      cancelLabel: "Hủy",
      variant: "brand",
    });
    if (!ok) return;
    startTransition(async () => {
      const res = await renewContractAction(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Đã tạo hợp đồng tái ký (nháp)");
      router.push(`/contracts/${res.data!.id}`);
      router.refresh();
    });
  }

  function openTermination() {
    startTransition(async () => {
      const res = await previewContractTerminationAction(id);
      if (!res.ok || !res.data) {
        toast.error(res.ok ? "Không tải được tác động thanh lý." : res.error);
        return;
      }
      setPreview(res.data);
      dialog.current?.showModal();
    });
  }

  function terminate(form: FormData) {
    if (!preview) return;
    const actions = preview.services.map((service) => ({
      customerServiceId: service.id,
      action: form.get(service.id) as "END" | "PAUSE",
      reason: String(form.get(service.id + "-reason") ?? ""),
    }));
    startTransition(async () => {
      const res = await terminateContractAction(id, false, actions, preview.version);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      dialog.current?.close();
      toast.success("Đã thanh lý hợp đồng");
      router.refresh();
    });
  }

  async function remove() {
    const ok = await confirm({
      title: "Xóa Hợp đồng",
      description: "Hợp đồng sẽ không còn hiển thị trong danh sách. Bạn có chắc chắn muốn xóa?",
      confirmLabel: "Xóa hợp đồng",
      cancelLabel: "Hủy",
      variant: "danger",
    });
    if (!ok) return;
    startTransition(async () => {
      const res = await deleteContractAction(id);
      if (!res.ok) { 
        toast.error(res.error); 
        return; 
      }
      toast.success("Đã xóa hợp đồng");
      router.push("/contracts");
      router.refresh();
    });
  }

  const canRenew = permissions.includes("contracts.create") && docType === "HOP_DONG" && (status === "ACTIVE" || status === "EXPIRED");
  const canTerminate = permissions.includes("contracts.terminate") && status === "ACTIVE";

  const btnCls = "rounded-lg border border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300 transition-all flex items-center gap-1.5 ";

  return (
    <div className="flex flex-wrap gap-2">
      {permissions.includes("contracts.create") && addendumEligible && <button onClick={() => router.push(`/contracts/new?parentId=${id}`)} disabled={pending} className={btnCls}>
        <FilePlus2 className="h-4 w-4 text-brand-500" /> Tạo phụ lục
      </button>}
      {canRenew && (
        <button onClick={renew} disabled={pending} className={btnCls}>
          <RefreshCw className="h-4 w-4 text-brand-500 animate-spin" style={{ animationDuration: '3s' }} /> Gia hạn / Tái ký
        </button>
      )}
      {canTerminate && (
        <button onClick={openTermination} disabled={pending} className={`${btnCls} text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/20`}>
          <Ban className="h-4 w-4" /> Thanh lý
        </button>
      )}
      <dialog ref={dialog} aria-labelledby="termination-title" className="m-auto max-h-[85vh] w-[min(36rem,92vw)] rounded-xl border border-zinc-200 p-5 backdrop:bg-black/40">
        {preview && <form action={terminate} className="space-y-4">
          <h2 id="termination-title" className="font-semibold">Thanh lý hợp đồng</h2>
          <p className="text-sm">Công nợ còn lại: {BigInt(preview.debt).toLocaleString("vi-VN")} đ</p>
          {preview.children.length > 0 && <p className="text-sm">Phụ lục sẽ đóng: {preview.children.join(", ")}</p>}
          {preview.services.map((service) => <fieldset key={service.id} className="space-y-2 rounded-lg border border-zinc-200 p-3 text-sm">
            <legend className="px-1 font-medium">{service.serviceCatalog.name}</legend>
            <select aria-label={"Xử lý " + service.serviceCatalog.name} name={service.id} defaultValue="END" className="w-full rounded border border-zinc-200 p-2">
              <option value="END">Kết thúc</option>
              <option value="PAUSE">Tạm dừng</option>
            </select>
            <label className="block">Lý do<input name={service.id + "-reason"} className="mt-1 w-full rounded border border-zinc-200 p-2" /></label>
          </fieldset>)}
          <div className="flex justify-end gap-2">
            <button type="button" className={btnCls} disabled={pending} onClick={() => dialog.current?.close()}>Hủy</button>
            <button className={btnCls} disabled={pending}>Xác nhận thanh lý</button>
          </div>
        </form>}
      </dialog>
      {permissions.includes("contracts.delete") && status === "DRAFT" && <button onClick={remove} disabled={pending} className={`${btnCls} text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/20`}>
        <Trash2 className="h-4 w-4" /> Xóa
      </button>}
    </div>
  );
}
