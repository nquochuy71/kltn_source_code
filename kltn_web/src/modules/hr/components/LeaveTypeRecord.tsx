"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, FileCog, LoaderCircle, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/common/ConfirmProvider";
import { getLeaveTypeSettingDetailAction, saveLeaveTypeSettingAction, type SaveLeaveTypeInput } from "@/modules/timekeeping/configuration-actions";
import { leaveActionData, leaveErrorMessage, uncertainLeaveResult } from "../leave-web-client";
import { LeaveTypeForm, leaveTypeButton, type LeaveTypeRecord as RecordData } from "./LeaveTypeForm";

const back = "/nghi-phep/cau-hinh";

export function LeaveTypeRecord({ code }: { code?: string }) {
  const router = useRouter(), confirm = useConfirm(), alive = useRef(true), mutation = useRef(false);
  const [reload, setReload] = useState(0), [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false);
  const [snapshot, setSnapshot] = useState<{ key: string; record: RecordData } | null>(null);
  const [failure, setFailure] = useState<{ key: string; error: string } | null>(null), [error, setError] = useState("");
  const key = JSON.stringify([code, reload]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!code) return;
    let active = true;
    getLeaveTypeSettingDetailAction(code).then(result => {
      if (!active) return;
      setSnapshot({ key, record: leaveActionData(result) }); setFailure(null); setError(""); setUncertain(false);
    }).catch(cause => { if (active) setFailure({ key, error: leaveErrorMessage(cause) }); });
    return () => { active = false; };
  }, [code, key]);
  useEffect(() => {
    if (!dirty && !busy) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty, busy]);
  const record = snapshot?.key === key ? snapshot.record : undefined;
  const loading = Boolean(code && !record && failure?.key !== key);
  const canDiscard = async () => !dirty || await confirm({ title: "Bỏ thay đổi chưa lưu?", confirmLabel: "Bỏ thay đổi", variant: "warning" });
  const refresh = async () => {
    if (busy || !await canDiscard()) return;
    setDirty(false); setReload(value => value + 1);
  };
  const save = async (value: SaveLeaveTypeInput) => {
    if (mutation.current || uncertain || code && !record) return;
    mutation.current = true; setBusy(true); setError("");
    try {
      const saved = leaveActionData(await saveLeaveTypeSettingAction(value, record
        ? { mode: "UPDATE", code: record.code, version: record.version } : { mode: "CREATE" }));
      if (!alive.current) return;
      toast.success("Đã lưu loại ngày nghỉ."); setDirty(false);
      if (!record) router.push(`${back}/${encodeURIComponent(saved.code)}`);
      else { setUncertain(false); setReload(current => current + 1); }
    } catch (cause) { if (alive.current) { setError(leaveErrorMessage(cause)); setUncertain(uncertainLeaveResult(cause)); } }
    finally { mutation.current = false; if (alive.current) setBusy(false); }
  };

  return <div className="space-y-4">
    <Link href={back} onClick={event => {
      if (busy || dirty) { event.preventDefault(); if (!busy) void canDiscard().then(accepted => { if (accepted) router.push(back); }); }
    }} className="inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-brand-600 focus-visible:outline-brand-500"><ArrowLeft className="h-4 w-4" />Loại ngày nghỉ</Link>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="flex items-center gap-2 text-2xl font-bold"><FileCog className="h-7 w-7 shrink-0 text-brand-500" />{code ? "Chi tiết loại ngày nghỉ" : "Tạo loại ngày nghỉ"}</h1>
      {code && <button type="button" aria-label="Tải lại" title="Tải lại" disabled={busy || loading} onClick={() => { void refresh(); }} className={`${leaveTypeButton} h-9 w-9 border border-zinc-200 !p-0 dark:border-zinc-700`}><RefreshCw aria-hidden="true" className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /></button>}
    </div>
    {loading && <p className="flex items-center gap-2 py-8 text-sm text-zinc-500"><LoaderCircle className="h-4 w-4 animate-spin" />Đang tải loại ngày nghỉ…</p>}
    {(error || failure?.key === key) && <p role="alert" className="text-sm text-red-600">{error || failure?.error}{uncertain ? code ? " Hãy tải lại chi tiết để đối chiếu trước khi sửa tiếp." : " Hãy quay lại danh sách để đối chiếu kết quả trước khi tạo tiếp." : ""}</p>}
    {(!code || record) && <LeaveTypeForm key={`${record?.code ?? "new"}:${record?.version ?? reload}`} record={record} busy={busy || uncertain} onSave={value => { void save(value); }}
      onCancel={() => { void canDiscard().then(accepted => { if (accepted) router.push(back); }); }} onDirtyChange={setDirty} />}
  </div>;
}
