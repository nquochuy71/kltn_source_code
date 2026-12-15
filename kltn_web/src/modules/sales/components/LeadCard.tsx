"use client";

import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { Building2, User, Phone, DollarSign, GripVertical, ExternalLink } from "lucide-react";
import Link from "next/link";
import type { ServiceStatus, OnboardingStatus } from "@prisma/client";
import {
  SERVICE_STATUS_LABEL,
  SERVICE_STATUS_COLOR,
  ONBOARDING_STATUS_LABEL,
  ONBOARDING_STATUS_COLOR,
} from "@/lib/format";

export type SerializedLead = {
  id: string;
  title: string;
  customerType: string;
  companyName: string | null;
  taxCode: string | null;
  identityCard: string | null;
  legalRepName?: string | null;
  legalRepTitle?: string | null;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  value: number;
  status: string;
  source: string | null;
  note: string | null;
  linkedCustomerId: string | null;
  linkedCustomer?: {
    id: string;
    fileCode: string | null;
    name: string;
    serviceStatus: ServiceStatus;
    onboardingStatus: OnboardingStatus;
  } | null;
  assignee: { id: string; name: string; email: string } | null;
  vatPercent?: number | null;
  discountPercent?: number | null;
  paymentTerms?: string | null;
  items: Array<{
    id: string;
    serviceCatalogId: string | null;
    serviceName: string;
    quantity: number;
    unitPrice: number;
    amount: number;
    note: string | null;
    billingType?: string | null;
    scopeIncluded?: string | null;
    scopeExcluded?: string | null;
    applicablePeriod?: string | null;
    documentVolume?: string | null;
    status?: string;
    cancelReason?: string | null;
    cancelledAt?: string | Date | null;
    cancelledById?: string | null;
  }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  customFields?: any;
  createdAt: Date;

  address?: string | null;
  businessField?: string | null;
  establishedAt?: Date | string | null;
  taxAgent?: string | null;
  vatMethod?: string | null;
  taxPeriod?: string | null;
  firstTaxPeriod?: string | null;
  accountingSoft?: string | null;
  invoiceSoft?: string | null;
  estimatedDocuments?: number | null;
  employeeCount?: number | null;
  hasPayrollBhxh?: boolean;
  priorAccountingStatus?: string | null;
  priorTaxObligation?: string | null;
};

export function LeadCardContent({
  lead,
}: {
  lead: SerializedLead;
}) {
  const formattedValue = new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
  }).format(lead.value);

  return (
    <>
      {/* Header & Source Tag */}
      <div className="flex items-center justify-between mb-2">
        <span className="inline-flex items-center rounded-md bg-zinc-100 dark:bg-zinc-800 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
          {lead.source || "Truyền thống"}
        </span>

        <span className="text-zinc-400 opacity-60 group-hover:opacity-100 transition-opacity">
          <GripVertical className="h-4 w-4" />
        </span>
      </div>

      {/* Lead Title — clicking the whole card (see LeadCard) opens details */}
      <p className="w-full text-left font-semibold text-sm text-zinc-900 dark:text-zinc-100 leading-snug mb-2 line-clamp-2 select-none group-hover:text-brand-500 transition-colors">
        {lead.title}
      </p>

      {/* Company info */}
      {lead.companyName && (
        <div className="flex items-center gap-1.5 text-xs text-zinc-500 mb-1.5 select-none">
          <Building2 className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          <span className="truncate">{lead.companyName}</span>
        </div>
      )}

      {/* Contact info */}
      {lead.contactName && (
        <div className="flex items-center gap-3 text-xs text-zinc-500 mb-3 select-none">
          <span className="flex items-center gap-1 truncate">
            <User className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            {lead.contactName}
          </span>
          {lead.contactPhone && (
            <span className="flex items-center gap-1 shrink-0 text-zinc-400">
              <Phone className="h-3 w-3" />
              {lead.contactPhone}
            </span>
          )}
        </div>
      )}

      {/* Khối theo dõi trạng thái Khách hàng (khi đã chốt hoặc liên kết khách hàng) */}
      {lead.linkedCustomer ? (
        <div className="mb-3 p-2 rounded-lg bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-zinc-800 text-xs select-none">
          <div className="flex items-center justify-between gap-1.5 mb-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-brand-100 dark:bg-brand-950 text-brand-700 dark:text-brand-300 shrink-0">
                {lead.linkedCustomer.fileCode || "KH"}
              </span>
              <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate text-[11px]" title={lead.linkedCustomer.name}>
                {lead.linkedCustomer.name}
              </span>
            </div>
            <Link
              href={`/customers/${lead.linkedCustomer.id}`}
              target="_blank"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              className="p-1 rounded-md text-zinc-400 hover:text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-950/60 transition-colors shrink-0"
              title="Mở hồ sơ khách hàng 360° (tab mới)"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold ${
                SERVICE_STATUS_COLOR[lead.linkedCustomer.serviceStatus] || "bg-zinc-100 text-zinc-700"
              }`}
            >
              {SERVICE_STATUS_LABEL[lead.linkedCustomer.serviceStatus] || lead.linkedCustomer.serviceStatus}
            </span>
            {lead.linkedCustomer.onboardingStatus && lead.linkedCustomer.onboardingStatus !== "ACTIVE" && (
              <span
                className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-medium ${
                  ONBOARDING_STATUS_COLOR[lead.linkedCustomer.onboardingStatus] || "bg-zinc-100 text-zinc-600"
                }`}
                title="Tiến độ Onboarding hồ sơ"
              >
                {ONBOARDING_STATUS_LABEL[lead.linkedCustomer.onboardingStatus] || lead.linkedCustomer.onboardingStatus}
              </span>
            )}
          </div>
        </div>
      ) : lead.status === "WON" ? (
        <div className="mb-3 px-2 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-900/50 text-[11px] text-amber-700 dark:text-amber-300 flex items-center justify-between select-none">
          <span className="font-medium">Đã chốt (Chờ liên kết hồ sơ KH)</span>
        </div>
      ) : null}

      {/* Value & Assignee footer */}
      <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between select-none">
        <div className="flex items-center gap-1 text-sm font-bold text-brand-500 dark:text-brand-400">
          <DollarSign className="h-4 w-4 shrink-0" />
          <span>{formattedValue}</span>
        </div>

        {lead.assignee && (
          <div
            className="h-6 w-6 rounded-full bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-400 font-bold text-[10px] flex items-center justify-center border border-brand-200/50"
            title={`Phụ trách: ${lead.assignee.name}`}
          >
            {lead.assignee.name.charAt(0)}
          </div>
        )}
      </div>
    </>
  );
}

export function LeadCard({
  lead,
  onOpenDetails,
}: {
  lead: SerializedLead;
  onOpenDetails: (lead: SerializedLead) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: lead.id,
  });

  const style = {
    transform: CSS.Translate.toString(transform),
    opacity: isDragging ? 0.3 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={() => { if (!isDragging) onOpenDetails(lead); }}
      className={`group relative rounded-lg border bg-white dark:bg-zinc-950 p-4  transition-all duration-200  cursor-pointer ${
        isDragging
          ? "border-brand-500 ring-2 ring-brand-500/30 opacity-30"
          : "border-zinc-200 dark:border-zinc-800 hover:border-brand-400/50 dark:hover:border-brand-600/40"
      }`}
    >
      <LeadCardContent lead={lead} />
    </div>
  );
}

export function LeadCardOverlay({ lead }: { lead: SerializedLead }) {
  return (
    <div className="rounded-lg border border-brand-500 bg-white dark:bg-zinc-950 p-4 shadow-2xl ring-2 ring-brand-500/40 scale-105 rotate-1 cursor-grabbing w-80 z-50">
      <LeadCardContent lead={lead} />
    </div>
  );
}
