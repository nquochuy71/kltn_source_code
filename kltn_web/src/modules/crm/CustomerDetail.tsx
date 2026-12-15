"use client";

import { CustomerTimelineTab } from "@/modules/crm/CustomerTimelineTab";
import { CustomerDetailTabs } from "@/modules/crm/CustomerDetailTabs";
import { CustomerProfileWorkspace } from "@/modules/crm/CustomerProfileWorkspace";
import Link from "next/link";
import { AttachmentUpload } from "@/modules/crm/AttachmentUpload";
import { ServiceStatusSelect } from "@/modules/crm/ServiceStatusSelect";
import { ContactPanel } from "@/modules/crm/ContactPanel";
import { BackToCustomers } from "@/modules/crm/BackToCustomers";
import { formatCurrency, formatDate, PIPELINE_LABEL } from "@/lib/format";
import { ServiceStatusBadge } from "@/components/common/StatusBadge";
import { CollapsibleSection } from "@/components/common/CollapsibleSection";
import { CustomerProfileCustomFields, CustomerProfileSection, CustomerProfileValue } from "@/modules/crm/CustomerProfileFields";
import { CustomerServicesSection } from "@/modules/crm/CustomerServicesSection";
import { FileWarning, Plus, FileText, Bell, Paperclip, ExternalLink } from "lucide-react";
import { useCallback } from "react";
import { useSalesRecord } from "@/modules/sales/use-sales-record";
import { DashboardDataState } from "@/components/shell/DashboardDataState";
import { getCustomerDetailAction } from "./customer-detail-action";

export function CustomerDetail({ id, revision }: { id: string; revision: string }) {
  const load = useCallback(async () => {
    const result = await getCustomerDetailAction(id);
    if (!result.ok || !result.data) throw new Error(result.ok ? "Không thể tải hồ sơ khách hàng." : result.error);
    return result.data;
  }, [id]);
  const { data, error, reload } = useSalesRecord("customers", id, revision, load);
  if (!data) return <DashboardDataState label="Đang tải hồ sơ khách hàng…" error={error} onRetry={reload} />;

  const { customer, viewerUserId, canEdit, staff, statuses, onboarding, conversions, reminders, services, discrepancy,
    uncontractedCount, latestDraftContract, latestWonLead, yearlyServices, contractedYears, customFieldDefinitions } = data;
  return (
    <CustomerProfileWorkspace key={customer.id} customer={customer} canEdit={canEdit}
      staff={staff} customFieldDefinitions={customFieldDefinitions}
      header={(
        <div className="min-w-0 flex-1">
          <BackToCustomers />
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="w-max min-w-0 max-w-full text-2xl font-bold text-zinc-900"><CustomerProfileValue name="name" label="Tên khách hàng" required heading /></h1>

            <ServiceStatusBadge value={customer.serviceStatus} />
            {customer.pipelineStage && customer.pipelineStage !== "ONBOARDING" && customer.pipelineStage !== "CHOT" && PIPELINE_LABEL[customer.pipelineStage] && (
              <span className="rounded-md bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/50 px-2.5 py-0.5 text-xs font-semibold text-blue-700 dark:text-blue-300">
                {PIPELINE_LABEL[customer.pipelineStage]}
              </span>
            )}
            {customer.needsReview && (
              <span className="rounded-md bg-amber-100 dark:bg-amber-950/40 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                Cần rà soát
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-500 mt-1">
            Mã hồ sơ: <span className="font-mono font-semibold">{customer.fileCode ?? "—"}</span>
          </p>
        </div>
      )}
      actions={canEdit ? <ServiceStatusSelect customerId={customer.id} value={customer.serviceStatus}
            manager={canEdit}
            contracts={customer.contracts.filter((contract) => contract.status === "ACTIVE").map(({ id, contractCode, contractType }) => ({ id, contractCode, contractType }))} /> : null}
    >

      {reminders.length > 0 && (
        <div className="space-y-1.5 rounded-xl border border-amber-600 dark:border-amber-900/40 dark:bg-amber-950/20 p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-400 flex items-center gap-1.5">
            <Bell className="h-3.5 w-3.5" /> Lưu ý quan trọng
          </div>
          {reminders.map((r, i) => (
            <div key={i} className="text-xs text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
              {r}
            </div>
          ))}
        </div>
      )}

      {/* Cảnh báo dịch vụ chưa có Hợp đồng bảo chứng */}
      {uncontractedCount > 0 && (
        latestDraftContract ? (
          /* Trường hợp 2: Đã có hợp đồng dự thảo đang chờ hoàn tất ký kết / phê duyệt */
          <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/40 bg-blue-50/60 dark:bg-blue-950/20 p-4 transition-all shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <div className="p-2 rounded-lg bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5">
                  <FileText className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-xs font-semibold text-blue-950 dark:text-blue-200">
                    Hợp đồng dịch vụ đang chờ ký kết / phê duyệt
                  </h4>
                  <p className="text-xs text-blue-900/90 dark:text-blue-300/90 mt-0.5 leading-relaxed">
                    Khách hàng đã có hợp đồng dự thảo <span className="font-semibold text-blue-950 dark:text-blue-100">[{latestDraftContract.contractCode || "Bản thảo"}]</span>. Dịch vụ chỉ được kích hoạt khi nằm trong hợp đồng/phụ lục đang có hiệu lực và đã đến thời gian cung ứng.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                <Link
                  href={`/contracts/${latestDraftContract.id}`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-2 text-xs font-medium transition-colors shadow-xs"
                >
                  <span>Xem hợp đồng dự thảo</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </div>
        ) : (
          /* Trường hợp 1: Chưa có hợp đồng nào */
          <div className="rounded-xl border border-brand-200 bg-brand-50/60 p-4 shadow-xs sm:p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-white text-brand-700 ring-1 ring-brand-200">
                  <FileWarning className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm font-semibold text-brand-900">
                    Dịch vụ chưa liên kết hợp đồng hiệu lực
                  </h4>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-700">
                    Khách hàng hiện có {uncontractedCount} dịch vụ chưa gắn hợp đồng. Cần lập hợp đồng để bảo đảm cơ sở pháp lý và đối soát công nợ.
                  </p>
                  {latestWonLead && (
                    <p className="mt-2 break-words text-xs text-zinc-600">
                      Báo giá liên quan: <span className="font-medium text-brand-800">{latestWonLead.title}</span>
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                {latestWonLead ? (
                  <Link
                    href={`/contracts/new?customerId=${customer.id}&fromLeadId=${latestWonLead.id}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 focus-visible:ring-2 focus-visible:ring-brand-500 text-white px-3.5 py-2 text-xs font-medium transition-colors shadow-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Tạo hợp đồng từ báo giá</span>
                  </Link>
                ) : (
                  <Link
                    href={`/contracts/new?customerId=${customer.id}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 focus-visible:ring-2 focus-visible:ring-brand-500 text-white px-3.5 py-2 text-xs font-medium transition-colors shadow-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Tạo hợp đồng mới</span>
                  </Link>
                )}
              </div>
            </div>
          </div>
        )
      )}

      {/* Customer Services Section (Bảng dịch vụ đang sử dụng) */}
      <CustomerServicesSection
        customerId={customer.id}
        customerStatus={customer.serviceStatus}
        customerName={customer.name}
        viewerUserId={viewerUserId}
        services={services}
        canManage={canEdit}
        discrepancy={discrepancy}
      />

      {yearlyServices.length > 0 && (
        <section className="rounded-lg border border-brand-200 p-4">
          <h2 className="font-semibold">Dịch vụ BCTC theo niên độ</h2>
          <ul className="mt-2 divide-y divide-brand-100 text-sm">
            {yearlyServices.map((item) => {
              const agreement = contractedYears.find((line) =>
                line.serviceCatalogId === item.serviceCatalogId && line.applicablePeriod === item.applicablePeriod);
              return (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>{item.serviceName} · Niên độ {item.applicablePeriod}</span>
                  {agreement ? (
                    <Link className="text-brand-700" href={`/contracts/${agreement.contractId}`}>
                      {agreement.contract.status === "DRAFT" ? "Hợp đồng nháp" : "Xem hợp đồng"}
                    </Link>
                  ) : (
                    <Link className="text-brand-700" href={`/contracts/new?fromLeadId=${item.leadId}`}>
                      Chờ hợp đồng
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <CustomerDetailTabs
        history={<CustomerTimelineTab className="rounded-none border-0 p-0" createdAt={customer.createdAt} statuses={statuses} onboarding={onboarding} attachments={customer.attachments} conversions={conversions} />}
        contractCount={customer.contracts.length}
        documentCount={customer.attachments.length}
        overview={(
          <div className="grid items-start gap-6 lg:grid-cols-3">
        {/* Legal information and custom fields */}
        <div className="lg:col-span-2 space-y-6">
          <CollapsibleSection title="" defaultOpen className="rounded-none border-0 p-0">
            <CustomerProfileSection section="legal" />
          </CollapsibleSection>

          <CustomerProfileCustomFields />
        </div>

        {/* Right Column: Contacts */}
        <div className="space-y-6 border-t border-zinc-200 pt-6 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
          <CollapsibleSection title="Người liên hệ" count={customer.contacts.length} defaultOpen className="rounded-none border-0 p-0">
            <ContactPanel
              bare
              customerId={customer.id}
              contacts={customer.contacts}
              canManage={canEdit || customer.assigneeId === viewerUserId || customer.managerId === viewerUserId || customer.executorId === viewerUserId}
            />
          </CollapsibleSection>
        </div>
      </div>
        )}
        tax={(
          <CollapsibleSection title="" defaultOpen className="rounded-none border-0 p-0">
            <CustomerProfileSection section="tax" />
        </CollapsibleSection>
        )}
        service={(
          <section>
            <CustomerProfileSection section="service" />
          </section>
        )}
        contracts={(
          <CollapsibleSection
          title=""
          className="rounded-none border-0 p-0"
          defaultOpen
          count={customer.contracts.length}
          extra={
            <Link
              href={`/contracts/new?customerId=${customer.id}`}
              className="rounded-lg bg-brand-500 hover:bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition-all"
            >
              + Tạo hợp đồng
            </Link>
          }
        >
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {customer.contracts.map((ct) => (
              <li key={ct.id} className="py-3 flex items-center justify-between text-sm">
                <div>
                  <Link href={`/contracts/${ct.id}`} className="font-semibold text-brand-600 dark:text-brand-400 hover:underline">
                    {ct.contractCode || "(Chưa đặt số HĐ)"}
                  </Link>
                  <span className="block text-xs text-zinc-500 mt-0.5">
                    Loại: {ct.serviceType || "—"} · Hạn: {formatDate(ct.expireAt)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 block">
                    {formatCurrency(ct.grossFee)}
                  </span>
                  <span className="inline-flex rounded-lg px-2 py-0.5 text-[10px] font-semibold bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 mt-1">
                    {ct.status}
                  </span>
                </div>
              </li>
            ))}
            {customer.contracts.length === 0 && (
              <li className="text-sm text-zinc-400 py-6 text-center">
                Chưa có hợp đồng dịch vụ.
              </li>
            )}
          </ul>
        </CollapsibleSection>
        )}
        documents={(
          <CollapsibleSection
          title=""
          className="rounded-none border-0 p-0"
          count={customer.attachments.length}
          defaultOpen
        >
          <div className="mb-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3">
            <AttachmentUpload customerId={customer.id} />
          </div>
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {customer.attachments.map((a) => (
              <li key={a.id} className="py-3 flex items-center justify-between text-sm">
                <div className="min-w-0 flex-1 pr-4">
                  {a.hasFile ? (
                    <a href={`/api/files/${a.id}`} target="_blank" rel="noopener noreferrer" className="font-semibold text-zinc-700 dark:text-zinc-300 hover:text-brand-600 hover:underline truncate flex items-center gap-1.5">
                      <Paperclip className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                      <span className="truncate">{a.originalName}</span>
                    </a>
                  ) : (
                    <span className="text-zinc-600 dark:text-zinc-400 truncate flex items-center gap-1.5">
                      <Paperclip className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                      <span className="truncate">{a.originalName}</span>
                    </span>
                  )}
                  <span className="text-[10px] text-zinc-400 block mt-0.5">
                    Dung lượng: {(((a.size ?? 0) / 1024)).toFixed(1)} KB · Ngày tải: {formatDate(a.createdAt)}
                  </span>
                </div>
              </li>
            ))}
            {customer.attachments.length === 0 && (
              <li className="text-sm text-zinc-400 py-6 text-center">
                Chưa có tài liệu đính kèm.
              </li>
            )}
          </ul>
        </CollapsibleSection>
        )}
      />
    </CustomerProfileWorkspace>
  );
}
