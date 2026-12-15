"use client";

import Link from "next/link";
import { ArrowLeft, CalendarCheck2 } from "lucide-react";
import type { MouseEventHandler, ReactNode } from "react";
import type { LeaveRequestListItem } from "../leave-service";
import { LEAVE_STATUS_LABELS } from "../leave-display";

export function LeaveRequestLayout({ title = "Chi tiết đơn nghỉ phép", back = "/hr/nghi-phep", backLabel = "Đơn của tôi", onBack, actions, status, children }: {
  title?: string; back?: string; backLabel?: string; onBack?: MouseEventHandler<HTMLAnchorElement>;
  actions: ReactNode; status?: ReactNode; children: ReactNode;
}) {
  return <div className="space-y-4">
    <Link href={back} onClick={onBack} className="inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-brand-600 focus-visible:outline-brand-500"><ArrowLeft className="h-4 w-4" />{backLabel}</Link>
    <h1 className="flex min-w-0 items-center gap-2 text-2xl font-bold"><CalendarCheck2 className="h-7 w-7 shrink-0 text-brand-500" />{title}</h1>
    <section className="rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-5 py-3 dark:border-zinc-800">
        <div className="flex flex-wrap items-center gap-2">{actions}</div>{status}
      </div>
      {children}
    </section>
  </div>;
}

export function LeaveRequestStatus({ status, approvalMode, firstApprovedAt }: {
  status: LeaveRequestListItem["status"] | "DRAFT"; approvalMode?: LeaveRequestListItem["approvalMode"]; firstApprovedAt?: string | null;
}) {
  const inApproval = status === "DRAFT" || status === "PENDING" || status === "APPROVED";
  const steps = inApproval ? [
    { label: "Nháp", current: status === "DRAFT" },
    ...(approvalMode !== "NO_VALIDATION" ? [
      { label: "Chờ duyệt", current: status === "PENDING" && !(approvalMode === "BOTH" && firstApprovedAt) },
      ...(approvalMode === "BOTH" ? [{ label: "Duyệt bước 2", current: status === "PENDING" && Boolean(firstApprovedAt) }] : []),
    ] : []),
    { label: "Đã duyệt", current: status === "APPROVED" },
  ] : [{ label: LEAVE_STATUS_LABELS[status], current: true }];
  return <ol aria-label="Trạng thái đơn" aria-live="polite" className="flex max-w-full rounded-md bg-zinc-100 text-xs dark:bg-zinc-800">{steps.map((step, index) => <li key={step.label} aria-current={step.current ? "step" : undefined} className={`relative flex h-9 w-28 min-w-0 items-center justify-center font-semibold ${step.current ? status === "REJECTED" ? "text-red-700 dark:text-red-300" : "text-brand-700 dark:text-brand-400" : "text-zinc-500 dark:text-zinc-400"}`}>
    <svg aria-hidden="true" viewBox="0 0 100 36" preserveAspectRatio="none" className={`absolute inset-0 h-full w-full ${step.current ? status === "REJECTED" ? "fill-red-50 stroke-red-600 dark:fill-red-950 dark:stroke-red-400" : "fill-brand-50 stroke-brand-600 dark:fill-brand-950 dark:stroke-brand-400" : "fill-transparent stroke-transparent"}`}>
      <path d={steps.length === 1 ? "M3 1 H97 Q99 1 99 3 V33 Q99 35 97 35 H3 Q1 35 1 33 V3 Q1 1 3 1 Z" : index === 0 ? "M3 1 H85 L99 18 L85 35 H3 Q1 35 1 33 V3 Q1 1 3 1 Z" : index === steps.length - 1 ? "M1 1 H97 Q99 1 99 3 V33 Q99 35 97 35 H1 L15 18 Z" : "M1 1 H85 L99 18 L85 35 H1 L15 18 Z"} />
    </svg><span className="relative px-3 text-center">{step.label}</span>
  </li>)}</ol>;
}
