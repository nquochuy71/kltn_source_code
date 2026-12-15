"use client";

import Link from "next/link";
import { ContractDocsPanel } from "@/modules/contract/ContractDocsPanel";
import { ContractDetailLayout } from "@/modules/contract/ContractDetailLayout";
import { ContractBillingScheduleCard } from "@/modules/contract/ContractBillingScheduleCard";
import { ContractForm } from "@/modules/contract/ContractForm";
import { ContractStatusButtons } from "@/modules/contract/ContractStatusButtons";
import { ContractActions } from "@/modules/contract/ContractActions";
import { ContractTree } from "@/modules/contract/ContractTree";
import { CONTRACT_STATUS_LABEL } from "@/modules/contract/constants";
import { ChevronLeft, GitFork } from "lucide-react";
import { useCallback } from "react";
import { useSalesRecord } from "@/modules/sales/use-sales-record";
import { DashboardDataState } from "@/components/shell/DashboardDataState";
import { getContractDetailAction } from "./contract-detail-action";

export function ContractDetail({ id, revision }: { id: string; revision: string }) {
  const load = useCallback(async () => {
    const result = await getContractDetailAction(id);
    if (!result.ok || !result.data) throw new Error(result.ok ? "Không thể tải hợp đồng." : result.error);
    return result.data;
  }, [id]);
  const { data, error, reload } = useSalesRecord("contracts", id, revision, load);
  if (!data) return <DashboardDataState label="Đang tải chi tiết hợp đồng…" error={error} onRetry={reload} />;

  const { c, docs, addendumEligible, defaultDraftDate, activationBlockedReason, canActivate, customers, family,
    serializedCatalogs, permissions, initial, locked, noteOnly, billingItems } = data;
  return (
    <ContractDetailLayout key={c.id} header={
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/contracts"
              className="rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900 p-2 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 transition-all shadow-2xs"
              title="Quay lại danh sách hợp đồng"
            >
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 md:text-2xl font-display">
                  {c.contractCode || "(Chưa đặt số HĐ)"}
                </h1>
                <span className="inline-flex rounded-md px-2.5 py-0.5 text-xs font-semibold bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-300">
                  {CONTRACT_STATUS_LABEL[c.status ?? "DRAFT"] ?? c.status}
                </span>
              </div>
            </div>
          </div>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <div id={`contract-form-actions-${c.id}`} />
            <ContractStatusButtons canActivate={canActivate} activationBlockedReason={activationBlockedReason} id={c.id} status={c.status ?? "DRAFT"} isRenewal={c.docType === "HOP_DONG" && !!c.parentContractId} />
            <ContractActions addendumEligible={addendumEligible} permissions={permissions} id={c.id} customerId={c.customerId} status={c.status ?? "DRAFT"} docType={c.docType} />
          </div>
        </div>
    }>

      {/* 2. Family Tree (Collapsible if > 1 node) */}
      {family.nodes.length > 1 && (
        <details className="group rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 shadow-xs">
          <summary className="flex items-center justify-between cursor-pointer font-bold text-xs uppercase tracking-wider text-zinc-700 dark:text-zinc-300 select-none">
            <span className="flex items-center gap-2">
              <GitFork className="h-4 w-4 text-brand-500" />
              Phả hệ văn bản ({family.nodes.length} văn bản: Gốc - Phụ lục - Tái ký)
            </span>
            <span className="text-[11px] font-normal text-zinc-400 group-open:hidden">
              Bấm để xem phả hệ
            </span>
            <span className="text-[11px] font-normal text-zinc-400 hidden group-open:inline">
              Thu gọn
            </span>
          </summary>
          <div className="mt-3 pt-3 border-t border-zinc-100 dark:border-zinc-800">
            <ContractTree nodes={family.nodes} rootId={family.rootId} currentId={c.id} />
          </div>
        </details>
      )}

      {/* 3. Main Split View: 2 Columns (Left: Form, Right: Document Viewer) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* CỘT TRÁI: FORM NHẬP THÔNG TIN (7/12 COLS TRÊN DESKTOP) */}
        <div className="xl:col-span-7 space-y-4">
          <ContractForm
            actionsTargetId={`contract-form-actions-${c.id}`}
            customers={customers}
            initial={initial}
            defaultDraftDate={defaultDraftDate}
            locked={locked}
            canExport={permissions.includes("contracts.docx")}
            noteOnly={noteOnly}
            serviceCatalogs={serializedCatalogs}
          />
          {c.contractType === "DINH_KY" && (
            <ContractBillingScheduleCard key={`${c.id}:${c.billingCycle}:${c.recurringNetFee}`} id={c.id}
              billingCycle={c.billingCycle} netFee={c.recurringNetFee}
              items={billingItems}
              canEdit={c.status === "DRAFT" && permissions.includes("contracts.edit")} />
          )}
        </div>

        {/* CỘT PHẢI: VIEW FILE HỢP ĐỒNG (5/12 COLS TRÊN DESKTOP, STICKY) */}
        <div className="space-y-4 xl:sticky xl:top-[calc(var(--contract-header-height)+var(--contract-sticky-top))] xl:col-span-5">
          <ContractDocsPanel
            contractId={c.id}
            canDelete={permissions.includes("contracts.delete")}
            protectManual={c.status !== "DRAFT"}
            docs={docs}
          />
        </div>
      </div>
    </ContractDetailLayout>
  );
}
