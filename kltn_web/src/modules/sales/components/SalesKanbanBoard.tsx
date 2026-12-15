"use client";

import { useState, useTransition, useEffect, useRef, useOptimistic } from "react";
import {
  DndContext,
  DragStartEvent,
  DragEndEvent,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { KanbanColumn, KANBAN_COLUMNS } from "./KanbanColumn";
import { SerializedLead, LeadCardOverlay } from "./LeadCard";
import { updateLeadStatusAction } from "../actions";
import { LeadStatus } from "@prisma/client";
import { Search, Plus, RefreshCw, Kanban, LayoutGrid, ArrowRight, Calendar, X, ChartNoAxesCombined, UserRound, Handshake, Package, ChevronDown, History } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CreateLeadModal } from "./CreateLeadModal";
import { ConvertLeadModal } from "./ConvertLeadModal";
import { SalesTableView } from "./SalesTableView";
import { toast } from "sonner";
import { CustomFieldDefinitionDto } from "@/lib/custom-fields/types";
import type { ServiceCatalogItem } from "./QuoteItemsFormSection";
import type { AssigneeUser } from "../lib/hierarchy-helper";
import { DateField } from "@/components/ui/date-field";
import { homNayIso } from "@/lib/date-vn";

function getWeekRangeIso(): { start: string; end: string } {
  const now = new Date();
  const vnDateStr = now.toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
  const [y, m, d] = vnDateStr.split("-").map(Number);
  const curr = new Date(Date.UTC(y, m - 1, d));
  const day = (curr.getUTCDay() + 6) % 7;
  const monday = new Date(curr);
  monday.setUTCDate(curr.getUTCDate() - day);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  return {
    start: monday.toISOString().slice(0, 10),
    end: sunday.toISOString().slice(0, 10),
  };
}

function getMonthRangeIso(): { start: string; end: string } {
  const vnDateStr = homNayIso();
  const [y, m] = vnDateStr.split("-").map(Number);
  const start = `${y}-${String(m).padStart(2, "0")}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { start, end };
}

function getLastMonthRangeIso(): { start: string; end: string } {
  const vnDateStr = homNayIso();
  let [y, m] = vnDateStr.split("-").map(Number);
  m -= 1;
  if (m === 0) {
    m = 12;
    y -= 1;
  }
  const start = `${y}-${String(m).padStart(2, "0")}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { start, end };
}

type DatePresetType = "ALL" | "TODAY" | "THIS_WEEK" | "THIS_MONTH" | "LAST_MONTH" | "CUSTOM";

const filterSelectClass = "h-10 w-full min-w-0 appearance-none truncate rounded-lg border border-zinc-200 bg-white pl-9 pr-9 text-sm text-zinc-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/30";

const DATE_PRESETS: { id: DatePresetType; label: string }[] = [
  { id: "ALL", label: "Tất cả" },
  { id: "TODAY", label: "Hôm nay" },
  { id: "THIS_WEEK", label: "Tuần này" },
  { id: "THIS_MONTH", label: "Tháng này" },
  { id: "LAST_MONTH", label: "Tháng trước" },
];

export function SalesKanbanBoard({
  currentUser,
  initialLeads,
  assignees,
  allStaff,
  customFieldDefinitions = [],
  catalog = [],
  onRefresh,
  onChanged,
}: {
  currentUser?: { id: string; role: string; name?: string | null };
  initialLeads: SerializedLead[];
  assignees: AssigneeUser[];
  allStaff?: AssigneeUser[];
  customFieldDefinitions?: CustomFieldDefinitionDto[];
  catalog?: ServiceCatalogItem[];
  onRefresh: () => Promise<void> | undefined;
  onChanged: () => Promise<void> | undefined;
}) {
  const router = useRouter();
  const openLeadDetails = (lead: SerializedLead) => router.push(`/sales/${lead.id}`);
  const staffList = allStaff && allStaff.length > 0 ? allStaff : assignees;
  const [leads, applyLeadStage] = useOptimistic(
    initialLeads,
    (current, change: { id: string; status: LeadStatus; lostReason?: string }) =>
      current.map((lead) => lead.id === change.id ? { ...lead, ...change } : lead),
  );
  const [viewMode, setViewMode] = useState<"kanban" | "table">(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("sales:viewMode");
      if (saved === "table" || saved === "kanban") return saved;
    }
    return "kanban";
  });
  const [activeLead, setActiveLead] = useState<SerializedLead | null>(null);
  const [selectedAssignee, setSelectedAssignee] = useState<string>(() => {
    if (currentUser?.role === "SALES" && currentUser.id) {
      return currentUser.id;
    }
    return "ALL";
  });
  const [selectedCustomerType, setSelectedCustomerType] = useState<string>("ALL");
  const [selectedService, setSelectedService] = useState<string>("ALL");
  const [selectedPeriod, setSelectedPeriod] = useState<string>("ALL");
  const [datePreset, setDatePreset] = useState<DatePresetType>("ALL");
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [leadForLostReason, setLeadForLostReason] = useState<SerializedLead | null>(null);
  const [pendingTransition, setPendingTransition] = useState<{
    lead: SerializedLead;
    targetStatus: LeadStatus;
  } | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [leadForConversion, setLeadForConversion] = useState<SerializedLead | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSelectPreset = (preset: DatePresetType) => {
    setDatePreset(preset);
    if (preset === "ALL") {
      setStartDate("");
      setEndDate("");
    } else if (preset === "TODAY") {
      const today = homNayIso();
      setStartDate(today);
      setEndDate(today);
    } else if (preset === "THIS_WEEK") {
      const { start, end } = getWeekRangeIso();
      setStartDate(start);
      setEndDate(end);
    } else if (preset === "THIS_MONTH") {
      const { start, end } = getMonthRangeIso();
      setStartDate(start);
      setEndDate(end);
    } else if (preset === "LAST_MONTH") {
      const { start, end } = getLastMonthRangeIso();
      setStartDate(start);
      setEndDate(end);
    }
  };

  const handleStartDateChange = (val: string) => {
    setStartDate(val);
    setDatePreset("CUSTOM");
  };

  const handleEndDateChange = (val: string) => {
    setEndDate(val);
    setDatePreset("CUSTOM");
  };

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5,
      },
    })
  );

  const handleDragStart = (event: DragStartEvent) => {
    const leadId = event.active.id as string;
    const found = leads.find((l) => l.id === leadId);
    if (found) {
      setActiveLead(found);
    }
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveLead(null);
    if (!over) return;

    const leadId = active.id as string;
    const targetStatus = over.id as LeadStatus;

    const currentLead = leads.find((l) => l.id === leadId);
    if (!currentLead || currentLead.status === targetStatus) return;

    // Nếu kéo thả vào cột thất bại (LOST), mở hộp thoại điền lý do
    if (targetStatus === ("LOST" as LeadStatus)) {
      setLeadForLostReason(currentLead);
      return;
    }

    if (targetStatus === ("WON" as LeadStatus)) {
      setLeadForConversion(currentLead);
      return;
    }

    // Mở popup xác nhận chuyển giai đoạn và nhập ghi chú trao đổi / tiến độ
    setPendingTransition({ lead: currentLead, targetStatus });
  };

  const handleViewModeChange = (mode: "kanban" | "table") => {
    setViewMode(mode);
    if (typeof window !== "undefined") {
      localStorage.setItem("sales:viewMode", mode);
    }
  };

  const handleStatusChange = async (leadId: string, targetStatus: LeadStatus) => {
    const currentLead = leads.find((l) => l.id === leadId);
    if (!currentLead || currentLead.status === targetStatus) return;

    if (targetStatus === ("LOST" as LeadStatus)) {
      setLeadForLostReason(currentLead);
      return;
    }

    if (targetStatus === ("WON" as LeadStatus)) {
      setLeadForConversion(currentLead);
      return;
    }

    // Mở popup xác nhận chuyển giai đoạn và nhập ghi chú trao đổi / tiến độ
    setPendingTransition({ lead: currentLead, targetStatus });
  };

  const handleConfirmTransition = (note?: string) => {
    if (!pendingTransition) return;
    const { lead, targetStatus } = pendingTransition;
    setPendingTransition(null);
    submitStatusChange(lead.id, targetStatus, note);
  };

  function submitStatusChange(leadId: string, status: LeadStatus, note?: string, lostReason?: string) {
    startTransition(async () => {
      applyLeadStage(lostReason ? { id: leadId, status, lostReason } : { id: leadId, status });
      try {
        const result = await updateLeadStatusAction(leadId, status, lostReason, undefined, undefined, undefined, note);
        if (!result.success) {
          const error = "error" in result && result.error;
          toast.error(error || "Không thể cập nhật trạng thái");
          return;
        }

        const title = KANBAN_COLUMNS.find((column) => column.id === status)?.title;
        const message = "message" in result && result.message;
        toast.success(status === "LOST"
          ? "Đã ghi nhận cơ hội bán hàng thất bại"
          : message || `Đã chuyển cơ hội sang: ${title}`);
        await onChanged();
      } catch {
        toast.error("Lỗi mạng khi cập nhật trạng thái");
      }
    });
  }

  // Đếm số lượng lead chưa có người nhận (đang hoạt động)
  const unassignedCount = leads.filter(
    (l) => (!l.assignee || !l.assignee.id) && l.status !== "WON" && l.status !== "LOST"
  ).length;

  // Trích xuất danh sách kỳ bắt đầu không trùng lặp từ lead để phục vụ bộ lọc
  const uniquePeriods = Array.from(
    new Set(leads.map((l) => l.firstTaxPeriod).filter(Boolean))
  ) as string[];

  const filteredLeads = leads.filter((l) => {
    const matchAssignee =
      selectedAssignee === "ALL"
        ? true
        : selectedAssignee === "UNASSIGNED"
        ? !l.assignee || !l.assignee.id
        : l.assignee?.id === selectedAssignee;
    const matchCustomerType = selectedCustomerType === "ALL" || l.customerType === selectedCustomerType;
    const matchService = selectedService === "ALL" || l.items?.some((it) => it.serviceCatalogId === selectedService);
    const matchPeriod = selectedPeriod === "ALL" || l.firstTaxPeriod === selectedPeriod;
    const matchDate = (() => {
      if (!startDate && !endDate) return true;
      const leadDate = new Date(l.createdAt).toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
      if (startDate && leadDate < startDate) return false;
      if (endDate && leadDate > endDate) return false;
      return true;
    })();
    const matchSearch =
      !searchQuery ||
      l.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (l.companyName && l.companyName.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (l.contactName && l.contactName.toLowerCase().includes(searchQuery.toLowerCase()));

    return matchAssignee && matchCustomerType && matchService && matchPeriod && matchDate && matchSearch;
  });

  // Chỉ tính tổng giá trị của các cơ hội đang hoạt động (không bao gồm WON và LOST)
  const activeLeads = filteredLeads.filter((l) => l.status !== "WON" && l.status !== "LOST");
  const grandTotalValue = activeLeads.reduce((sum, l) => sum + l.value, 0);
  const formattedGrandTotal = new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
  }).format(grandTotalValue);

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 px-1 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold tracking-tight text-brand-700">
          <Link href="/sales/mau-bieu" className="inline-flex items-center gap-3 rounded-lg hover:text-brand-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40">
            <ChartNoAxesCombined className="h-7 w-7 shrink-0" aria-hidden="true" />
            Mẫu báo giá
          </Link>
        </h1>
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex h-10 items-center rounded-lg border border-zinc-200 bg-zinc-100 p-1" role="group" aria-label="Chế độ xem cơ hội">
            <button type="button" onClick={() => handleViewModeChange("kanban")} aria-pressed={viewMode === "kanban"}
              className={`inline-flex h-8 items-center justify-center gap-2 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${viewMode === "kanban" ? "bg-white text-brand-700 shadow-sm" : "text-zinc-600 hover:bg-white/60"}`}>
              <Kanban className="h-4 w-4" aria-hidden="true" />
              Kanban
            </button>
            <button type="button" onClick={() => handleViewModeChange("table")} aria-pressed={viewMode === "table"}
              className={`inline-flex h-8 items-center justify-center gap-2 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${viewMode === "table" ? "bg-white text-brand-700 shadow-sm" : "text-zinc-600 hover:bg-white/60"}`}>
              <LayoutGrid className="h-4 w-4" aria-hidden="true" />
              Bảng
            </button>
          </div>
          <button type="button" onClick={() => setIsModalOpen(true)}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40">
            <Plus className="h-4 w-4" aria-hidden="true" />
            Thêm Cơ hội
          </button>
        </div>
      </header>

      <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-3 shadow-sm sm:p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-zinc-500" aria-hidden="true" />
            <input type="text" aria-label="Tìm cơ hội bán hàng" value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)} placeholder="Tìm theo cơ hội, công ty..."
              className="h-10 w-full rounded-lg border border-zinc-200 bg-white pl-9 pr-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/30" />
          </div>
          <button type="button" onClick={() => startTransition(async () => { await onRefresh(); })} disabled={isPending} title="Làm mới" aria-label="Làm mới cơ hội"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-200 text-zinc-600 transition-colors hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:cursor-not-allowed disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${isPending ? "animate-spin motion-reduce:animate-none" : ""}`} aria-hidden="true" />
          </button>
          {unassignedCount > 0 && (
            <button type="button" aria-pressed={selectedAssignee === "UNASSIGNED"}
              onClick={() => setSelectedAssignee(selectedAssignee === "UNASSIGNED" ? "ALL" : "UNASSIGNED")}
              className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${selectedAssignee === "UNASSIGNED" ? "border-amber-600 bg-amber-500 text-white" : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"}`}>
              <span className="h-2 w-2 rounded-full bg-current" aria-hidden="true" />
              {unassignedCount} chưa nhận
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative min-w-0">
            <UserRound className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-zinc-500" aria-hidden="true" />
            <select aria-label="Người phụ trách" value={selectedAssignee} onChange={(event) => setSelectedAssignee(event.target.value)}
              className={filterSelectClass}>
              <option value="ALL">Mọi người phụ trách</option>
              <option value="UNASSIGNED">Chưa phân công</option>
              {assignees.map((user) => <option key={user.id} value={user.id}>{user.name} ({user.role})</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-zinc-500" aria-hidden="true" />
          </div>

          <div className="relative min-w-0">
            <Handshake className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-zinc-500" aria-hidden="true" />
            <select aria-label="Loại khách hàng" value={selectedCustomerType} onChange={(event) => setSelectedCustomerType(event.target.value)}
              className={filterSelectClass}>
              <option value="ALL">Mọi loại khách hàng</option>
              <option value="DOANH_NGHIEP">Doanh nghiệp</option>
              <option value="HO_KINH_DOANH">Hộ kinh doanh</option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-zinc-500" aria-hidden="true" />
          </div>

          <div className="relative min-w-0">
            <Package className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-zinc-500" aria-hidden="true" />
            <select aria-label="Gói dịch vụ" value={selectedService} onChange={(event) => setSelectedService(event.target.value)}
              className={filterSelectClass}>
              <option value="ALL">Mọi gói dịch vụ</option>
              {catalog.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-zinc-500" aria-hidden="true" />
          </div>
          <div className="relative min-w-0">
            <Calendar className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-zinc-500" aria-hidden="true" />
            <select aria-label="Kỳ bắt đầu" value={selectedPeriod} onChange={(event) => setSelectedPeriod(event.target.value)}
              className={filterSelectClass}>
              <option value="ALL">Mọi kỳ bắt đầu</option>
              {uniquePeriods.map((period) => <option key={period} value={period}>{period}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-zinc-500" aria-hidden="true" />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-zinc-100 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 text-sm font-medium text-zinc-600">
              <History className="h-4 w-4 shrink-0" aria-hidden="true" />
              Tiếp nhận:
            </span>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Khoảng thời gian tiếp nhận">
              {DATE_PRESETS.map((preset) => (
                <button key={preset.id} type="button" onClick={() => handleSelectPreset(preset.id)} aria-pressed={datePreset === preset.id}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${datePreset === preset.id ? "bg-brand-500 text-white" : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"}`}>
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 text-sm sm:w-auto">
            <div className="flex w-full flex-col gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-3 focus-within:border-brand-500 focus-within:ring-1 focus-within:ring-brand-500/30 sm:w-auto sm:flex-row sm:items-center sm:gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <label htmlFor="sales-date-from" className="text-zinc-500">Từ</label>
                <DateField id="sales-date-from" value={startDate} onChange={handleStartDateChange}
                  placeholder="dd/mm/yyyy" className="min-w-0 flex-1 sm:w-32 sm:flex-none [&>input]:border-0 [&>input]:bg-transparent [&>input]:px-0 [&>input]:pr-8 [&>input]:focus:ring-0" />
              </div>
              <ArrowRight className="hidden h-3.5 w-3.5 shrink-0 text-zinc-400 sm:block" aria-hidden="true" />
              <div className="flex min-w-0 items-center gap-2">
                <label htmlFor="sales-date-to" className="text-zinc-500">Đến</label>
                <DateField id="sales-date-to" value={endDate} onChange={handleEndDateChange}
                  placeholder="dd/mm/yyyy" className="min-w-0 flex-1 sm:w-32 sm:flex-none [&>input]:border-0 [&>input]:bg-transparent [&>input]:px-0 [&>input]:pr-8 [&>input]:focus:ring-0" align="right" />
              </div>
            </div>
            <button type="button" onClick={() => handleSelectPreset("ALL")} disabled={!startDate && !endDate} title="Xóa khoảng ngày lọc"
              className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-xs text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:cursor-not-allowed disabled:opacity-50">
              <X className="h-3.5 w-3.5" aria-hidden="true" /> Xóa lọc
            </button>
          </div>
        </div>
      </div>

      {/* Main View Area: Kanban vs Table */}
      {viewMode === "kanban" ? (
        <DndContext
          sensors={sensors}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={() => setActiveLead(null)}
        >
          <div className="flex gap-4 overflow-x-auto pb-4 scrollbar-thin">
            {KANBAN_COLUMNS.map((col) => {
              const columnLeads = filteredLeads.filter((l) => l.status === col.id);
              return (
                <KanbanColumn
                  key={col.id}
                  column={col}
                  leads={columnLeads}
                  onOpenDetails={openLeadDetails}
                />
              );
            })}
          </div>

          <DragOverlay dropAnimation={{ duration: 150, easing: "cubic-bezier(0.18, 0.67, 0.6, 1.22)" }}>
            {activeLead ? <LeadCardOverlay lead={activeLead} /> : null}
          </DragOverlay>
        </DndContext>
      ) : (
        <SalesTableView
          leads={filteredLeads}
          filterKey={JSON.stringify([selectedAssignee, selectedCustomerType, selectedService, selectedPeriod, datePreset, startDate, endDate, searchQuery])}
          onOpenDetails={openLeadDetails}
          onConvertLead={setLeadForConversion}
          onStatusChange={handleStatusChange}
          assignees={assignees}
        />
      )}

      {/* Modal create lead */}
      <CreateLeadModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        assignees={staffList}
        currentUser={currentUser}
        customFieldDefinitions={customFieldDefinitions}
        catalog={catalog}
        onSuccess={onChanged}
      />

      {/* Modal convert won lead to customer */}
      {leadForConversion && (
        <ConvertLeadModal
          isOpen={leadForConversion !== null}
          lead={leadForConversion}
          assignees={staffList}
          onClose={() => setLeadForConversion(null)}
          onSuccess={onChanged}
        />
      )}

      {/* Modal nhập lý do thất bại (LostReasonModal) */}
      <LostReasonModal
        isOpen={leadForLostReason !== null}
        onClose={() => setLeadForLostReason(null)}
        onSubmit={(reason) => {
          const leadId = leadForLostReason?.id;
          if (!leadId) return;
          setLeadForLostReason(null);
          submitStatusChange(leadId, "LOST", undefined, reason);
        }}
      />

      {/* Modal xác nhận chuyển giai đoạn & ghi chú trao đổi */}
      <TransitionConfirmModal
        key={pendingTransition ? `${pendingTransition.lead.id}-${pendingTransition.targetStatus}` : "closed"}
        isOpen={pendingTransition !== null}
        lead={pendingTransition?.lead || null}
        targetStatus={pendingTransition?.targetStatus || null}
        onClose={() => setPendingTransition(null)}
        onSubmit={handleConfirmTransition}
      />
    </div>
  );
}

// Component Modal thu thập lý do đóng cơ hội thất bại
function LostReasonModal({
  isOpen,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-md rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 shadow-2xl animate-in zoom-in-95 duration-200">
        <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50 mb-2">
          Lý do cơ hội thất bại
        </h3>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-4 leading-relaxed">
          Vui lòng điền lý do thất bại để đóng cơ hội bán hàng này (bắt buộc).
        </p>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          required
          rows={3}
          placeholder="Ví dụ: Khách hàng chê phí dịch vụ cao, đã chọn đối thủ cạnh tranh..."
          className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none resize-none mb-4"
        />
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-zinc-650 dark:text-zinc-350 transition-colors cursor-pointer"
          >
            Hủy bỏ
          </button>
          <button
            type="button"
            onClick={() => {
              if (reason.trim()) {
                onSubmit(reason.trim());
              } else {
                toast.error("Vui lòng nhập lý do thất bại");
              }
            }}
            className="rounded-lg bg-red-650 hover:bg-red-700 text-white px-4 py-2.5 text-xs font-semibold   transition-all cursor-pointer"
          >
            Xác nhận thất bại
          </button>
        </div>
      </div>
    </div>
  );
}

// Component Modal xác nhận chuyển giai đoạn cơ hội kèm ghi chú
function TransitionConfirmModal({
  isOpen,
  lead,
  targetStatus,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  lead: SerializedLead | null;
  targetStatus: LeadStatus | null;
  onClose: () => void;
  onSubmit: (note?: string) => void;
}) {
  const [note, setNote] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => {
        textareaRef.current?.focus();
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  if (!isOpen || !lead || !targetStatus) return null;

  const currentStatusTitle = KANBAN_COLUMNS.find((c) => c.id === lead.status)?.title || lead.status;
  const targetStatusTitle = KANBAN_COLUMNS.find((c) => c.id === targetStatus)?.title || targetStatus;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onSubmit(note.trim() || undefined);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div
      onKeyDown={handleKeyDown}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-md rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 shadow-2xl animate-in zoom-in-95 duration-200">
        <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50 mb-1">
          Chuyển giai đoạn cơ hội
        </h3>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-3 truncate font-medium">
          {lead.title} {lead.companyName ? `• ${lead.companyName}` : ""}
        </p>

        <div className="flex items-center gap-2 p-3 mb-4 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs">
          <span className="font-semibold text-zinc-700 dark:text-zinc-300 px-2.5 py-1 rounded-md bg-white dark:bg-zinc-800 ">
            {currentStatusTitle}
          </span>
          <ArrowRight className="h-4 w-4 text-zinc-400 shrink-0" />
          <span className="font-semibold text-brand-600 dark:text-brand-400 px-2.5 py-1 rounded-md bg-brand-50 dark:bg-brand-950/60 border border-brand-200 dark:border-brand-800/40 ">
            {targetStatusTitle}
          </span>
        </div>

        <div className="space-y-1.5 mb-5">
          <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
            Ghi chú trao đổi / Lý do chuyển giai đoạn (tùy chọn)
          </label>
          <textarea
            ref={textareaRef}
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={3}
            placeholder="Ví dụ: Đã tư vấn nhu cầu, khách hẹn chiều gửi dự toán..."
            className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:border-brand-500 focus:outline-none resize-none"
          />
          <div className="flex items-center justify-between text-[11px] text-zinc-400 pt-0.5">
            <span>Ghi chú lưu vết Audit Log.</span>
            <span className="text-[10px] bg-zinc-100 dark:bg-zinc-800/80 px-1.5 py-0.5 rounded border border-zinc-200 dark:border-zinc-700/60 font-mono">
              ↵ Enter xác nhận • Shift+Enter xuống dòng
            </span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-zinc-650 dark:text-zinc-350 transition-colors cursor-pointer"
          >
            Hủy bỏ (Esc)
          </button>
          <button
            type="button"
            onClick={() => onSubmit(note.trim() || undefined)}
            className="rounded-lg bg-brand-600 hover:bg-brand-700 text-white px-4 py-2.5 text-xs font-semibold transition-all cursor-pointer"
          >
            Xác nhận chuyển (↵)
          </button>
        </div>
      </div>
    </div>
  );
}
