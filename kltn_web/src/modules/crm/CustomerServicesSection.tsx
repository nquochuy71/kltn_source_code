"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { 
  Play, 
  Pause, 
  Square, 
  Layers, 
  CheckCircle2, 
  AlertCircle,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
} from "lucide-react";
import { DateField } from "@/components/ui/date-field";
import { formatDate, daysUntil } from "@/lib/format";
import { 
  updateCustomerServiceStatusAction, 
  activateCustomerAndServicesAction,
  syncCustomerServicesFromContractsAction,
} from "./customerActions";
import type { DiscrepancyResult } from "./service";
import { generateTasksForServiceAction } from "@/modules/ops/actions";
import { UserProfilePopover } from "@/components/ui/UserProfilePopover";

export type CustomerServiceItemData = {
  id: string;
  customerId: string;
  billingCycle: string;
  workFrequency: string | null;
  active: boolean;
  status: "PENDING" | "ACTIVE" | "PAUSED" | "ENDED";
  statusReason: string | null;
  activationBlockedReason: string | null;
  statusEffectiveAt: Date | string | null;
  startDate: Date | string | null;
  endDate: Date | string | null;
  negotiatedPrice: bigint | number | null;
  note: string | null;
  createdAt?: Date | string | null;
  serviceCatalog: {
    id: string;
    code: string;
    name: string;
    category: string;
    taskCategory?: {
      id: string;
      code: string;
      name: string;
    } | null;
  };
  contractLinks: Array<{
    id: string;
    status: string;
    contract: {
      id: string;
      contractCode: string | null;
      status: string | null;
      effectiveAt: Date | string | null;
      expireAt: Date | string | null;
    };
    contractServiceItem?: {
      id: string;
      name: string;
      unitPrice: bigint | number;
    } | null;
  }>;
  assignee?: { id: string; name: string } | null;
  manager?: { id: string; name: string } | null;
  reviewer?: { id: string; name: string } | null;
  statusUpdatedBy?: { id: string; name: string } | null;
};

interface Props {
  customerId: string;
  customerStatus: string;
  customerName: string;
  viewerUserId?: string;
  services: CustomerServiceItemData[];
  canManage: boolean;
  discrepancy?: DiscrepancyResult;
}

export function CustomerServicesSection({
  customerId,
  customerStatus,
  customerName,
  viewerUserId,
  services,
  canManage,
  discrepancy,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // State for status change modal
  const [selectedService, setSelectedService] = useState<CustomerServiceItemData | null>(null);
  const [nextStatus, setNextStatus] = useState<"ACTIVE" | "PAUSED" | "ENDED" | null>(null);
  const [statusReason, setStatusReason] = useState("");
  const [effectiveDate, setEffectiveDate] = useState(() => new Date().toISOString().slice(0, 10));

  // State for quick task generation modal
  const [generatingService, setGeneratingService] = useState<CustomerServiceItemData | null>(null);
  const [genPeriod, setGenPeriod] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });

  const isLead = customerStatus === "LEAD" || customerStatus === "REVIEWING";
  const activationBlocked = services.some((service) => service.activationBlockedReason !== null);

  function openStatusModal(cs: CustomerServiceItemData, targetStatus: "ACTIVE" | "PAUSED" | "ENDED") {
    setSelectedService(cs);
    setNextStatus(targetStatus);
    setStatusReason(
      targetStatus === "ACTIVE" 
        ? "Kế toán đã rà soát hồ sơ và kích hoạt vận hành" 
        : targetStatus === "PAUSED" 
        ? "Tạm dừng dịch vụ theo yêu cầu khách hàng" 
        : "Kết thúc dịch vụ"
    );
    setEffectiveDate(new Date().toISOString().slice(0, 10));
  }

  function handleSaveStatus() {
    if (!selectedService || !nextStatus) return;

    startTransition(async () => {
      const res = await updateCustomerServiceStatusAction(
        customerId,
        selectedService.id,
        nextStatus,
        statusReason,
        effectiveDate
      );

      if (!res.ok) {
        toast.error(res.error || "Không thể cập nhật trạng thái dịch vụ");
        return;
      }

      toast.success(
        nextStatus === "ACTIVE" 
          ? "Đã kích hoạt dịch vụ vận hành" 
          : nextStatus === "PAUSED" 
          ? "Đã tạm dừng dịch vụ" 
          : "Đã kết thúc dịch vụ"
      );
      setSelectedService(null);
      setNextStatus(null);
      router.refresh();
    });
  }

  function handleActivateAll() {
    if (!confirm(`Bạn có chắc chắn muốn chuyển khách hàng "${customerName}" sang ĐANG HOẠT ĐỘNG và kích hoạt tất cả ${services.length} dịch vụ không?`)) {
      return;
    }

    startTransition(async () => {
      const serviceIds = services.map((s) => s.id);
      const res = await activateCustomerAndServicesAction(customerId, serviceIds);
      if (!res.ok) {
        toast.error(res.error || "Không thể kích hoạt khách hàng");
        return;
      }

      toast.success("Đã kích hoạt khách hàng và toàn bộ dịch vụ thành công!");
      router.refresh();
    });
  }

  function handleSyncServices() {
    startTransition(async () => {
      const res = await syncCustomerServicesFromContractsAction(customerId);
      if (!res.ok) {
        toast.error(res.error || "Không thể đồng bộ danh mục dịch vụ");
        return;
      }

      toast.success("Đã đồng bộ danh mục dịch vụ từ Hợp đồng thành công!");
      router.refresh();
    });
  }

  function handleGenerateTasks() {
    if (!generatingService) return;

    startTransition(async () => {
      const res = await generateTasksForServiceAction(generatingService.id, genPeriod);
      if (!res.success) {
        toast.error(res.error || "Không thể sinh công việc");
        return;
      }

      toast.success(`Đã sinh ${res.data?.created ?? 0} công việc cho kỳ ${genPeriod}`);
      setGeneratingService(null);
      router.refresh();
    });
  }

  const cycleLabels: Record<string, string> = {
    THANG: "Hàng tháng",
    QUY: "Hàng quý",
    NAM: "Hàng năm",
    VU_VIEC: "Vụ việc / Một lần",
    THEO_KY_KE_KHAI_KHACH_HANG: "Theo kỳ khai thuế",
  };

  const excessCatalogIds = new Set(
    discrepancy?.type === "EXCESS_SERVICES"
      ? discrepancy.services.map((s) => s.serviceCatalogId)
      : []
  );

  return (
    <div className="min-w-0 space-y-4 rounded-xl border border-brand-100 bg-white p-4 shadow-xs sm:p-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-zinc-100 dark:border-zinc-800">
        <div>
          <div className="flex items-center gap-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700"><Layers className="size-4" /></span>
            <h2 className="text-base font-semibold text-zinc-900">
              Dịch vụ đang sử dụng
            </h2>
            <span className="inline-flex items-center rounded-full bg-brand-50 dark:bg-brand-950/40 px-2.5 py-0.5 text-xs font-medium text-brand-700 dark:text-brand-300 border border-brand-200/50 dark:border-brand-800/50">
              {services.length}
            </span>
          </div>
        </div>

        {canManage && isLead && services.length > 0 && !activationBlocked && (
          <button
            onClick={handleActivateAll}
            disabled={isPending}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-semibold shadow-xs transition-colors"
          >
            <CheckCircle2 className="h-4 w-4" /> Kích hoạt toàn bộ dịch vụ
          </button>
        )}
      </div>

      {/* Banner Cảnh báo Đối soát Hợp đồng & Dịch vụ */}
      {discrepancy?.hasDiscrepancy && (
        <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-4">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div className="flex items-start gap-3">
              <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-700">
                <AlertTriangle className="h-4 w-4" />
              </div>
              <div>
                <h4 className="text-sm font-semibold text-zinc-900">
                  {discrepancy.type === "MISSING_SERVICES" && "Hợp đồng có hiệu lực — phát hiện dịch vụ chưa kích hoạt"}
                  {discrepancy.type === "EXCESS_SERVICES" && "Lệch danh mục dịch vụ so với hợp đồng mới"}
                  {discrepancy.type === "EXPIRED_CONTRACT_GRACE" && "Hợp đồng hết hạn — đang gối đầu chờ tái ký"}
                  {discrepancy.type === "UNAPPROVED_CONTRACT" && "Dịch vụ đang chạy nhưng chưa có hợp đồng hiệu lực"}
                </h4>
                <p className="mt-1 text-xs leading-relaxed text-zinc-700">
                  {discrepancy.message}
                </p>
                {discrepancy.services.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {discrepancy.services.map((s) => (
                      <span
                        key={`${s.serviceCatalogId}:${s.contractId ?? ""}`}
                        className="inline-flex max-w-full items-center rounded-md border border-amber-200/80 bg-white px-2.5 py-1 text-xs font-medium text-amber-900"
                      >
                        {discrepancy.type !== "EXCESS_SERVICES" && s.contractId ? <Link className="hover:underline" href={`/contracts/${s.contractId}`}>
                          {s.name}{s.contractCode ? ` · ${s.contractCode}` : ""}
                        </Link> : s.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {canManage && (
              <div className="flex flex-wrap items-center gap-2 self-start lg:shrink-0 lg:self-center">
                {(discrepancy.type === "MISSING_SERVICES" || discrepancy.type === "EXCESS_SERVICES") && (
                  <button
                    onClick={handleSyncServices}
                    disabled={isPending}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50 text-white px-3 py-1.5 text-xs font-medium transition-colors shadow-xs"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isPending ? "animate-spin" : ""}`} />
                    {discrepancy.type === "MISSING_SERVICES" ? "Bật dịch vụ để sinh việc" : "Đồng bộ từ HĐ mới"}
                  </button>
                )}
                {discrepancy.type !== "EXCESS_SERVICES" && discrepancy.contractId && (
                  <Link
                    href={`/contracts/${discrepancy.contractId}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 dark:border-amber-700/60 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors shadow-xs"
                  >
                    <span>Xem HĐ</span>
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Services Table */}
      {services.length === 0 ? (
        <div className="text-center py-10 text-zinc-400 text-sm">
          Khách hàng chưa đăng ký dịch vụ nào. Hợp đồng khi chốt Sales hoặc tạo mới sẽ tự động liên kết các dịch vụ tại đây.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-brand-100" tabIndex={0} role="region" aria-label="Bảng dịch vụ khách hàng">
          <table className="w-full min-w-[66rem] text-left text-sm">
            <thead className="bg-brand-50/70">
              <tr className="border-b border-zinc-100 dark:border-zinc-800 text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">
                <th className="px-3 py-3">Dịch vụ</th>
                <th className="px-3 py-3">Tần suất</th>
                <th className="px-3 py-3">Trạng thái</th>
                <th className="px-3 py-3">Ngày hiệu lực</th>
                <th className="px-3 py-3">Phụ trách</th>
                <th className="px-3 py-3">Hợp đồng</th>
                {canManage && <th className="px-3 py-3 text-right">Thao tác</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
              {services.map((cs) => {
                const activeContractLink = cs.contractLinks[0];
                const active = activeContractLink?.status === "ACTIVE" && activeContractLink.contract.status === "ACTIVE"
                  && (!activeContractLink.contract.effectiveAt || new Date(activeContractLink.contract.effectiveAt) <= new Date())
                  && (!activeContractLink.contract.expireAt || new Date(activeContractLink.contract.expireAt).toISOString().slice(0, 10) >= new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }));
                const cycle = cs.workFrequency || cs.billingCycle || "THANG";
                const isExcess = excessCatalogIds.has(cs.serviceCatalog.id);
                const isRecent = cs.statusReason?.includes("từ chốt cơ hội bán hàng") || (cs.createdAt ? (daysUntil(cs.createdAt) != null && daysUntil(cs.createdAt)! >= -30) : false);

                return (
                  <tr key={cs.id} className="hover:bg-zinc-50/60 dark:hover:bg-zinc-900/30 transition-colors">
                    <td className="px-3 py-4 align-top">
                      <div className="font-medium text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5 flex-wrap">
                        <span>{cs.serviceCatalog.name}</span>
                        {isRecent && (
                          <span className="inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800">
                            Mới thêm
                          </span>
                        )}
                        {isExcess && (
                          <span className="inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                            Không còn trong HĐ
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-3 py-4 align-top text-xs text-zinc-600 dark:text-zinc-300">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800/80 font-medium text-zinc-700 dark:text-zinc-300">
                        {cycleLabels[cs.billingCycle] || cs.billingCycle || cycleLabels[cycle] || cycle}
                      </span>
                    </td>

                    <td className="px-3 py-4 align-top">
                      {cs.status === "ACTIVE" ? (
                        <span className="text-xs font-medium text-emerald-700">
                          Đang hoạt động
                        </span>
                      ) : cs.status === "PENDING" ? (
                        <span className="text-xs font-medium text-amber-700">
                          Chờ kích hoạt
                        </span>
                      ) : cs.status === "PAUSED" ? (
                        <span className="text-xs font-medium text-orange-700">
                          Tạm dừng
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-zinc-600">
                          Đã kết thúc
                        </span>
                      )}
                    </td>

                    <td className="px-3 py-4 align-top text-xs text-zinc-600 dark:text-zinc-400">
                      <div>
                        {cs.statusEffectiveAt ? (
                          <span className="font-medium text-zinc-800 dark:text-zinc-200">HL: {formatDate(cs.statusEffectiveAt)}</span>
                        ) : cs.startDate ? (
                          <span className="font-medium text-zinc-800 dark:text-zinc-200">Từ: {formatDate(cs.startDate)}</span>
                        ) : (
                          <span>—</span>
                        )}
                      </div>
                    </td>

                    <td className="px-3 py-4 align-top text-xs text-zinc-600 dark:text-zinc-400">
                      {cs.assignee?.name ? (
                        <UserProfilePopover
                          assignee={cs.assignee}
                          viewerUserId={viewerUserId}
                          trigger={<span>{cs.assignee.name}</span>}
                          className="font-medium text-brand-700 hover:underline focus-visible:underline"
                        />
                      ) : (
                        <span className="text-zinc-400 italic">Chưa phân công</span>
                      )}
                    </td>

                    <td className="px-3 py-4 align-top text-xs">
                      {activeContractLink?.contract ? (
                        <div className="flex items-center gap-2 whitespace-nowrap">
                          <Link
                            href={`/contracts/${activeContractLink.contract.id}`}
                            className="font-medium text-brand-600 hover:underline"
                          >
                            {activeContractLink.contract.contractCode || "Hợp đồng"}
                          </Link>
                          {active ? (
                            <span className="font-medium text-emerald-700">
                              Có hiệu lực
                            </span>
                          ) : activeContractLink.contract.status === "DRAFT" ? (
                            <span className="font-medium text-amber-700">
                              Bản thảo (Chờ ký)
                            </span>
                          ) : (
                            <span className="font-medium text-zinc-600">
                              {activeContractLink.status === "REPLACED" ? "Đã thay thế" : "HĐ đã đóng hoặc ngoài kỳ"}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="font-medium text-rose-700">Chưa gắn HĐ</span>
                       )}
                    </td>

                    {canManage && (
                      <td className="py-4 pr-3 align-top text-right space-x-1 whitespace-nowrap">
                        {cs.status !== "ACTIVE" && cs.activationBlockedReason === null && (
                          <button
                            onClick={() => openStatusModal(cs, "ACTIVE")}
                            disabled={isPending}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 px-2.5 py-1 text-xs font-medium transition-colors"
                            title="Kích hoạt dịch vụ"
                          >
                            <Play className="h-3 w-3" /> Kích hoạt
                          </button>
                        )}

                        {cs.status === "ACTIVE" && (
                          <>
                            <button
                              onClick={() => {
                                setGeneratingService(cs);
                              }}
                              disabled={isPending}
                              className="inline-flex items-center gap-1 rounded-md bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 hover:bg-brand-100 dark:hover:bg-brand-900/60 border border-brand-200 dark:border-brand-800 px-2.5 py-1 text-xs font-medium transition-colors"
                              title="Sinh công việc cho kỳ"
                            >
                              <RefreshCw className="h-3 w-3" /> Sinh việc
                            </button>

                            <button
                              onClick={() => openStatusModal(cs, "PAUSED")}
                              disabled={isPending}
                              className="inline-flex items-center gap-1 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800 px-2.5 py-1 text-xs font-medium transition-colors"
                              title="Tạm dừng dịch vụ"
                            >
                              <Pause className="h-3 w-3" aria-hidden="true" /> Tạm dừng
                            </button>
                          </>
                        )}

                        {cs.status !== "ENDED" && (
                          <button
                            onClick={() => openStatusModal(cs, "ENDED")}
                            disabled={isPending}
                            className="inline-flex items-center gap-1 rounded-md bg-zinc-50 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-700 border border-zinc-200 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium transition-colors"
                            title="Kết thúc dịch vụ"
                          >
                            <Square className="h-3 w-3" /> Kết thúc
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal Change Status */}
      {selectedService && nextStatus && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-zinc-900 p-6 shadow-xl border border-zinc-200 dark:border-zinc-800 space-y-4">
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
              {nextStatus === "ACTIVE" ? (
                <>
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  Kích hoạt Dịch vụ Vận hành
                </>
              ) : nextStatus === "PAUSED" ? (
                <>
                  <Pause className="h-5 w-5 text-amber-500" />
                  Tạm dừng Dịch vụ
                </>
              ) : (
                <>
                  <AlertCircle className="h-5 w-5 text-rose-500" />
                  Kết thúc Dịch vụ
                </>
              )}
            </h3>

            <p className="text-xs text-zinc-500">
              Dịch vụ: <strong>{selectedService.serviceCatalog.name}</strong> ({selectedService.serviceCatalog.code})
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1">
                  Ngày hiệu lực *
                </label>
                <DateField
                  value={effectiveDate}
                  onChange={(val) => setEffectiveDate(val)}
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1">
                  Lý do / Ghi chú thay đổi
                </label>
                <textarea
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  rows={3}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-2.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-500"
                  placeholder="Nhập lý do thay đổi trạng thái dịch vụ..."
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => {
                  setSelectedService(null);
                  setNextStatus(null);
                }}
                disabled={isPending}
                className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-4 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-all"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleSaveStatus}
                disabled={isPending || !effectiveDate}
                className={`rounded-lg px-4 py-2 text-xs font-semibold text-white transition-all ${
                  nextStatus === "ACTIVE"
                    ? "bg-emerald-600 hover:bg-emerald-700"
                    : nextStatus === "PAUSED"
                    ? "bg-amber-600 hover:bg-amber-700"
                    : "bg-rose-600 hover:bg-rose-700"
                }`}
              >
                {isPending ? "Đang lưu..." : "Xác nhận"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Quick Generate Tasks */}
      {generatingService && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-zinc-900 p-6 shadow-xl border border-zinc-200 dark:border-zinc-800 space-y-4">
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
              Sinh việc theo Dịch vụ
            </h3>

            <p className="text-xs text-zinc-500">
              Sinh quy trình công việc cho dịch vụ <strong>{generatingService.serviceCatalog.name}</strong>.
            </p>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1">
                Kỳ làm việc (YYYY-MM) *
              </label>
              <input
                type="text"
                value={genPeriod}
                onChange={(e) => setGenPeriod(e.target.value)}
                placeholder="2026-06"
                pattern="^\d{4}-(0[1-9]|1[0-2])$"
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-2.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setGeneratingService(null)}
                disabled={isPending}
                className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-4 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-all"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleGenerateTasks}
                disabled={isPending || !genPeriod}
                className="rounded-lg bg-brand-600 hover:bg-brand-700 px-4 py-2 text-xs font-semibold text-white transition-all shadow-xs"
              >
                {isPending ? "Đang sinh việc..." : "Bắt đầu sinh việc"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
