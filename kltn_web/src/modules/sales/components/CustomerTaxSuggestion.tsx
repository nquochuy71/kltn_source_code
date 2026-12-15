"use client";

import { useEffect, useState } from "react";
import { checkTaxCodeLiveAction } from "../actions";

type Result = Awaited<ReturnType<typeof checkTaxCodeLiveAction>>;
type Customer = NonNullable<Result["customer"]>;

export function CustomerTaxSuggestion({ value, selectedId, leadId, onSelect }: {
  value: string;
  selectedId: string | null;
  leadId?: string;
  onSelect: (customer: Customer) => void;
}) {
  const taxCode = value.replace(/[^0-9]/g, "");
  const [match, setMatch] = useState<{ taxCode: string; result: Result } | null>(null);
  const [dismissed, setDismissed] = useState("");

  useEffect(() => {
    if (!/^(?:\d{10}|\d{12}|\d{13})$/.test(taxCode)) return;
    let active = true;
    const timer = setTimeout(() => {
      void checkTaxCodeLiveAction(taxCode, leadId).then((result) => {
        if (active) setMatch({ taxCode, result });
      }).catch(() => {
        if (active) setMatch(null);
      });
    }, 400);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [taxCode, leadId]);

  if (!match || match.taxCode !== taxCode) return null;
  const { customer, hasOpenLead } = match.result;
  const suggestion = customer && customer.id !== selectedId && dismissed !== taxCode ? customer : null;
  if (!suggestion && !hasOpenLead) return null;

  return (
    <div className="mt-2 rounded-md border border-brand-200 bg-brand-50 p-3 text-sm">
      {hasOpenLead && <p role="status">Mã số thuế/CCCD này đã có cơ hội bán hàng chưa hoàn tất.</p>}
      {suggestion && <>
      <p role="status">Phát hiện khách hàng cũ: <strong>{suggestion.name}</strong> {suggestion.fileCode}</p>
      <div className="mt-2 flex flex-wrap gap-3">
        <button type="button" className="font-medium text-brand-700" onClick={() => onSelect(suggestion)}>Nạp thông tin khách hàng</button>
        <button type="button" className="text-zinc-600" onClick={() => setDismissed(taxCode)}>Bỏ qua</button>
      </div>
      </>}
    </div>
  );
}
