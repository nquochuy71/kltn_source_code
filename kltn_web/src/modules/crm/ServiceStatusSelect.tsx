"use client";

import { useState, useTransition } from "react";
import type { ServiceStatus } from "@prisma/client";
import { useRouter } from "next/navigation";
import { SERVICE_STATUS_LABEL } from "@/lib/format";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { DateField } from "@/components/ui/date-field";
import { erpButtonClass } from "@/components/ui/erp-button";
import { canTransitionCustomerStatus, customerToday, describeCustomerStatusChange, handoverLabels } from "./status-schema";
import { transitionCustomerStatusAction } from "./customerActions";

const field = "mt-1 block w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none";
const statuses: ServiceStatus[] = ["LEAD", "REVIEWING", "ACTIVE", "PAUSED", "CHURNED", "DISSOLVED"];

function daysBefore(date: string, days: number, minimum: string) {
  if (!date) return "";
  const value = new Date(date + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() - days);
  const result = value.toISOString().slice(0, 10);
  return result < minimum ? minimum : result;
}

export function ServiceStatusSelect({ customerId, value, manager, contracts }: {
  customerId: string;
  value: ServiceStatus;
  manager: boolean;
  contracts: { id: string; contractCode: string | null; contractType: string }[];
}) {
  const router = useRouter();
  const [target, setTarget] = useState<ServiceStatus | null>(null);
  const [error, setError] = useState("");
  const [effectiveDate, setEffectiveDate] = useState(customerToday);
  const [pausedUntil, setPausedUntil] = useState("");
  const [reminder, setReminder] = useState("");
  const [closing, setClosing] = useState<FormData | null>(null);
  const [contractReason, setContractReason] = useState("");
  const [pending, start] = useTransition();
  const options = statuses.filter((status) => {
    if (!canTransitionCustomerStatus(value, status)) return false;
    if (status === "PAUSED") return manager;
    if (status === "CHURNED" || status === "DISSOLVED") return manager;
    if (value === "PAUSED" || value === "CHURNED") return manager && status === "ACTIVE";
    return true;
  });
  if (!options.length) return null;

  function close() {
    setTarget(null);
    setClosing(null);
    setError("");
  }

  function submit(fd: FormData, selectedContracts: string[] = []) {
    const reasonDetail = String(fd.get("reasonDetail") ?? "");
    const raw = {
      status: target, effectiveDate, reasonDetail,
      pausedUntil: target === "PAUSED" ? pausedUntil : undefined,
      pauseReminderAt: target === "PAUSED" ? reminder : undefined,
      reasonCategory: fd.get("reasonCategory") || undefined, dissolutionRef: fd.get("dissolutionRef") || undefined,
      handoverChecklist: target === "CHURNED"
        ? Object.fromEntries(Object.keys(handoverLabels).map((key) => [key, fd.get(key)])) : undefined,
      contractIds: selectedContracts, contractReason: selectedContracts.length ? contractReason : undefined,
    };
    setError("");
    start(async () => {
      try {
        const result = await transitionCustomerStatusAction(customerId, raw, fd);
        if (!result.ok) { setError(result.error ?? "Không thể lưu trạng thái."); return; }
        close();
        router.refresh();
      } catch {
        setError("Không thể kết nối để lưu trạng thái.");
      }
    });
  }

  const heading = target === "PAUSED" && value === "PAUSED" ? "Gia hạn tạm ngưng"
    : target === "ACTIVE" && (value === "PAUSED" || value === "CHURNED") ? "Tái kích hoạt dịch vụ"
    : target ? SERVICE_STATUS_LABEL[target] : "";

  return (
    <>
      <details className="relative">
        <summary className={erpButtonClass("secondary") + " cursor-pointer list-none"}>Đổi trạng thái</summary>
        <div className="absolute right-0 z-20 mt-1 grid min-w-48 rounded-lg border border-zinc-200 bg-white p-1 shadow-lg">
          {options.map((status) => (
            <button key={status} type="button" className="rounded-md px-3 py-2 text-left text-sm hover:bg-brand-50"
              onClick={(event) => {
                event.currentTarget.closest("details")?.removeAttribute("open");
                setTarget(status); setEffectiveDate(customerToday()); setPausedUntil(""); setReminder("");
              }}>
              {status === "PAUSED" && value === "PAUSED" ? "Gia hạn tạm ngưng" : SERVICE_STATUS_LABEL[status]}
            </button>
          ))}
        </div>
      </details>
      <Sheet open={target !== null} onOpenChange={(open) => { if (!open && !pending) close(); }}>
        <SheetContent side="right" className="flex flex-col overflow-hidden bg-white">
          <header className="shrink-0 border-b border-zinc-200 p-5 pr-12">
            <SheetTitle>{closing ? "Xác nhận thanh lý hợp đồng" : heading}</SheetTitle>
          </header>
          {target && (
            <form className="flex min-h-0 flex-1 flex-col" key={target + String(Boolean(closing))} onSubmit={(event) => {
              event.preventDefault();
              const fd = new FormData(event.currentTarget);
              if (closing) {
                const requiredIds = contracts.filter((c) => target === "DISSOLVED" || c.contractType !== "VU_VIEC").map((c) => c.id);
                submit(closing, [...requiredIds, ...fd.getAll("closeContract").map(String)]);
              } else if ((target === "CHURNED" || target === "DISSOLVED") && contracts.length) {
                setContractReason(describeCustomerStatusChange({
                  status: target,
                  reasonDetail: String(fd.get("reasonDetail") ?? ""),
                  reasonCategory: String(fd.get("reasonCategory") ?? ""),
                  dissolutionRef: String(fd.get("dissolutionRef") ?? ""),
                }));
                setClosing(fd);
              } else submit(fd);
            }}>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-sm">
                {closing ? (
                  <>
                    <p>{target === "DISSOLVED" ? "Xác nhận thanh lý toàn bộ hợp đồng đang hiệu lực." : "Có thể giữ hợp đồng vụ việc. Các hợp đồng bắt buộc thanh lý đã được đánh dấu."}</p>
                    {contracts.map((contract) => {
                      const required = target === "DISSOLVED" || contract.contractType !== "VU_VIEC";
                      return <label className="flex gap-2 rounded-lg border border-zinc-200 p-3" key={contract.id}>
                        <input type="checkbox" name="closeContract" value={contract.id} defaultChecked={required} disabled={required} />
                        {contract.contractCode ?? "Hợp đồng chưa có số"} {required ? "· Bắt buộc" : "· Vụ việc"}
                      </label>;
                    })}
                    <label className="block">Lý do thanh lý<textarea className={field} value={contractReason}
                      onChange={(event) => setContractReason(event.target.value)} maxLength={4000} /></label>
                  </>
                ) : (
                  <>
                    <div><p className="mb-1">Ngày hiệu lực</p><DateField value={effectiveDate} onChange={setEffectiveDate} required aria-label="Ngày hiệu lực" /></div>
                    {target === "PAUSED" && (
                      <>
                        <div><p className="mb-1">Tạm ngưng đến ngày</p><DateField value={pausedUntil} onChange={(date) => {
                          setPausedUntil(date); setReminder(daysBefore(date, 15, effectiveDate));
                        }} required aria-label="Tạm ngưng đến ngày" /></div>
                        <div><p className="mb-1">Ngày nhắc hạn</p><DateField value={reminder} onChange={setReminder} required aria-label="Ngày nhắc hạn" /></div>
                        <div className="flex flex-wrap gap-2">
                          {[7, 15, 30].map((days) => <button key={days} type="button" disabled={!pausedUntil}
                            className={erpButtonClass("secondary", "sm")} onClick={() => setReminder(daysBefore(pausedUntil, days, effectiveDate))}>Trước {days} ngày</button>)}
                        </div>
                      </>
                    )}
                    {(target === "PAUSED" || target === "CHURNED") && <label className="block">Nhóm lý do
                      <select name="reasonCategory" className={field} required defaultValue="">
                        <option value="" disabled>Chọn nhóm lý do</option>
                        {(target === "PAUSED"
                          ? ["Thông báo tạm ngừng", "Khách hàng yêu cầu", "Khó khăn tài chính", "Khác"]
                          : ["Tự tuyển kế toán", "Chuyển đơn vị dịch vụ", "Chi phí", "Chất lượng dịch vụ", "Ngừng hoạt động hoặc nợ tồn", "Khác"]
                        ).map((label) => <option key={label}>{label}</option>)}
                      </select>
                    </label>}
                    {target === "DISSOLVED" && <label className="block">Số quyết định hoặc thông báo đóng MST<input className={field} name="dissolutionRef" required maxLength={200} /></label>}
                    <label className="block">Lý do và giải trình (Tùy chọn)<textarea name="reasonDetail" className={field} rows={3} maxLength={4000} placeholder="Ghi chú thêm bối cảnh hoặc căn cứ nội bộ nếu có" /></label>
                    {target === "CHURNED" && <fieldset className="space-y-3 rounded-lg border border-zinc-200 p-3">
                      <legend className="px-1 font-semibold">Bàn giao</legend>
                      {Object.entries(handoverLabels).map(([key, label]) => <label className="block" key={key}>{label}
                        <select className={field} name={key} required defaultValue="">
                          <option value="" disabled>Chọn tình trạng</option>
                          <option value="DONE">Đã bàn giao / hoàn tất</option>
                          <option value="PENDING">Chưa bàn giao / chưa hoàn tất</option>
                          <option value="NA">Không áp dụng</option>
                        </select>
                      </label>)}
                    </fieldset>}
                    <label className="block">Tài liệu minh chứng (tùy chọn)<input name="files" type="file" multiple className={field} /></label>
                  </>
                )}
              </div>
              {error && <p role="alert" className="shrink-0 bg-red-50 px-5 py-2 text-sm text-red-800">{error}</p>}
              <footer className="flex shrink-0 justify-end gap-2 border-t border-zinc-200 p-4">
                <button type="button" className={erpButtonClass("secondary")} disabled={pending} onClick={close}>Hủy</button>
                <button type="submit" className={erpButtonClass()} disabled={pending}>{pending ? "Đang lưu…" : "Xác nhận"}</button>
              </footer>
            </form>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
