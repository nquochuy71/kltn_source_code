"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { MoneyInput } from "@/components/common/MoneyInput";
import { erpButtonClass } from "@/components/ui/erp-button";
import { suggestedRecurringFee } from "./recurring-fee";
import { updateContractBillingScheduleAction } from "./actions";
import { useReportContractEditor } from "./ContractEditorState";

export function ContractBillingScheduleCard({ id, billingCycle, netFee, items, canEdit }: {
  id: string;
  billingCycle: string | null;
  netFee: string | null;
  items: { unit: string | null; unitPrice: string }[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [cycle, setCycle] = useState(billingCycle ?? "");
  const [fee, setFee] = useState(netFee ?? "");
  useReportContractEditor("billing", canEdit && (cycle !== (billingCycle ?? "") || fee !== (netFee ?? "")), pending);
  const recurring = items.filter((item) => ["Tháng", "Quý", "Năm"].includes(item.unit ?? ""));
  const suggestion = suggestedRecurringFee(recurring, cycle);

  return (
    <form className="space-y-3 rounded-lg border border-brand-200 bg-white p-4" onSubmit={(event) => {
      event.preventDefault();
      if (!canEdit) return;
      const data = new FormData();
      data.set("billingCycle", cycle);
      data.set("recurringNetFee", fee);
      startTransition(async () => {
        const result = await updateContractBillingScheduleAction(id, data);
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        toast.success("Đã lưu cấu hình thu phí");
        router.refresh();
      });
    }}>
      <h2 className="font-semibold">Cấu hình thu phí định kỳ</h2>
      <fieldset disabled={!canEdit || pending} className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">
          Chu kỳ tính phí
          <select value={cycle} onChange={(event) => setCycle(event.target.value)} className="rounded border border-zinc-300 p-2">
            <option value="">Chưa cấu hình</option>
            <option value="THANG">Hàng tháng</option>
            <option value="QUY">Hàng quý</option>
            <option value="NAM">Hàng năm</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Phí mỗi kỳ trước VAT
          <MoneyInput value={fee} onChange={setFee} className="rounded border border-zinc-300 p-2" />
        </label>
        {canEdit && suggestion != null && (
          <button className="text-left text-sm text-brand-700 underline" type="button" onClick={() => setFee(suggestion.toString())}>
            Dùng mức gợi ý {suggestion.toLocaleString("vi-VN")} đ/kỳ
          </button>
        )}
        {canEdit && <button className={erpButtonClass("primary")} type="submit">Lưu cấu hình thu phí</button>}
      </fieldset>
    </form>
  );
}
