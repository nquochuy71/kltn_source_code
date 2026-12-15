"use client";

import { useState, useTransition } from "react";
import {
  Plus,
  Search,
  Edit,
  Trash2,
  Package,
  Settings,
  Check,
  X,
  Lock,
  Unlock,
  Layers,
  AlertTriangle,
} from "lucide-react";
import {
  saveServiceCatalogItemAction,
  deleteServiceCatalogItemAction,
  setServiceCatalogActiveAction,
  toggleServiceStageAction,
  toggleServiceTemplateAction,
} from "@/modules/services/actions";
import {
  saveTaskCategoryAction,
  saveTaskStageAction,
  saveTaskTemplateAction,
  setCategoryGateEnabledAction,
} from "@/modules/ops/actions";
import { cn } from "@/lib/utils";
import { erpButtonClass } from "@/components/ui/erp-button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { SERVICE_CATEGORIES, SERVICE_UNITS } from "@/modules/services/schema";

type ServiceCatalogItem = {
  id: string;
  code: string;
  name: string;
  category: string;
  description: string | null;
  basePrice: number;
  costPrice: number | null;
  unit: string | null;
  active: boolean;
  taskCategoryId: string | null;
  billingCycles: string[];
  vatPercent: number;
  disabledStageIds: string[];
  disabledTemplateIds: string[];
  taskCategory?: {
    id: string;
    name: string;
    code: string;
  } | null;
};

type TaskCategorySelect = {
  id: string;
  name: string;
  code: string;
};

type TaskStage = {
  id: string;
  name: string;
  order: number;
  active: boolean;
  categoryId: string;
};

type TaskTemplate = {
  id: string;
  code: string;
  name: string;
  groupCode: string;
  stageId: string;
  categoryId: string;
  isRequiredDefault: boolean;
  isGate: boolean;
  requiresReview: boolean;
  benchmarkHours: number;
  appliesWhen: string;
  sortOrder: number;
  active: boolean;
};

interface ServiceCatalogConfiguratorProps {
  initialServices: ServiceCatalogItem[];
  taskCategories: TaskCategorySelect[];
  allStages: TaskStage[];
  allTemplates: TaskTemplate[];
  gateConfig: {
    enabled: boolean;
    perCategory: Record<string, boolean>;
  };
}

const CATEGORY_COLORS: Record<string, string> = {
  CNTT: "bg-blue-50 text-blue-700 border-blue-200/50 dark:bg-blue-950/30 dark:text-blue-400 dark:border-blue-900/30",
  Marketing: "bg-pink-50 text-pink-700 border-pink-200/50 dark:bg-pink-950/30 dark:text-pink-400 dark:border-pink-900/30",
  "Kế toán": "bg-emerald-50 text-emerald-700 border-emerald-200/50 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-900/30",
  "Pháp lý": "bg-purple-50 text-purple-700 border-purple-200/50 dark:bg-purple-950/30 dark:text-purple-400 dark:border-purple-900/30",
  HR: "bg-orange-50 text-orange-700 border-orange-200/50 dark:bg-orange-950/30 dark:text-orange-400 dark:border-orange-900/30",
  "Đào tạo": "bg-yellow-50 text-yellow-700 border-yellow-200/50 dark:bg-yellow-950/30 dark:text-yellow-400 dark:border-yellow-900/30",
  "Thiết kế": "bg-teal-50 text-teal-700 border-teal-200/50 dark:bg-teal-950/30 dark:text-teal-400 dark:border-teal-900/30",
  "Văn phòng": "bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-900 dark:text-zinc-400 dark:border-zinc-800",
};

export default function ServiceCatalogConfigurator({
  initialServices,
  taskCategories,
  allStages,
  allTemplates,
  gateConfig,
}: ServiceCatalogConfiguratorProps) {
  const [isPending, startTransition] = useTransition();
  const [services, setServices] = useState<ServiceCatalogItem[]>(initialServices);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedFilterCategory, setSelectedFilterCategory] = useState("All");
  
  // Local state for categories to support inline addition
  const [categoriesList, setCategoriesList] = useState<TaskCategorySelect[]>(taskCategories);
  const [showNewCategoryForm, setShowNewCategoryForm] = useState(false);
  const [newCategoryData, setNewCategoryData] = useState({ name: "", code: "" });

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryData.name.trim() || !newCategoryData.code.trim()) return;

    startTransition(async () => {
      const res = await saveTaskCategoryAction(null, {
        name: newCategoryData.name.trim(),
        code: newCategoryData.code.trim().toUpperCase(),
        active: true,
      });
      if (res.success && res.data) {
        displaySuccess("Tạo quy trình SOP mới thành công!");
        const newCat = {
          id: res.data.id,
          name: res.data.name,
          code: res.data.code,
        };
        setCategoriesList([...categoriesList, newCat]);
        setFormData({ ...formData, taskCategoryId: res.data.id });
        setNewCategoryData({ name: "", code: "" });
        setShowNewCategoryForm(false);
      } else {
        displayError(res.error || "Gặp lỗi khi tạo quy trình SOP.");
      }
    });
  };

  // Selection states for form/SOP editor
  const [editingItem, setEditingItem] = useState<ServiceCatalogItem | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [formTab, setFormTab] = useState<"info" | "sop">("info");

  // Form states
  const [formData, setFormData] = useState({
    code: "",
    name: "",
    category: "CNTT",
    description: "",
    basePrice: 0,
    costPrice: 0,
    unit: "Gói",
    active: true,
    taskCategoryId: "",
    billingCycles: ["THANG"],
    vatPercent: 8,
  });

  // SOP Editor States (when taskCategoryId is linked)
  const [sopStageTab, setSopStageTab] = useState<string>("");
  const [editingStageId, setEditingStageId] = useState<string | null>(null);
  const [stageForm, setStageForm] = useState({ name: "", order: 0, active: true });

  // Per-service disabled state (optimistic UI)
  const [localDisabledStageIds, setLocalDisabledStageIds] = useState<string[]>([]);
  const [localDisabledTemplateIds, setLocalDisabledTemplateIds] = useState<string[]>([]);

  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [templateForm, setTemplateForm] = useState({
    code: "",
    name: "",
    groupCode: "AC",
    isRequiredDefault: true,
    isGate: false,
    requiresReview: false,
    benchmarkHours: 1.0,
    appliesWhen: "always",
    sortOrder: 0,
    active: true,
  });

  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const displaySuccess = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 3000);
  };

  const displayError = (msg: string) => {
    setErrorMsg(msg);
    setTimeout(() => setErrorMsg(null), 4000);
  };

  const handleEditClick = (item: ServiceCatalogItem, defaultTab: "info" | "sop" = "info") => {
    setEditingItem(item);
    setFormData({
      code: item.code,
      name: item.name,
      category: item.category,
      description: item.description || "",
      basePrice: item.basePrice,
      costPrice: item.costPrice || 0,
      unit: item.unit || "Gói",
      active: item.active,
      taskCategoryId: item.taskCategoryId || "",
      billingCycles: item.billingCycles,
      vatPercent: item.vatPercent,
    });
    // Sync disabled SOP state for this service
    setLocalDisabledStageIds(item.disabledStageIds ?? []);
    setLocalDisabledTemplateIds(item.disabledTemplateIds ?? []);
    setFormTab(defaultTab);
    setShowForm(true);
  };

  const handleCreateClick = () => {
    setEditingItem(null);
    setFormData({
      code: "",
      name: "",
      category: "CNTT",
      description: "",
      basePrice: 0,
      costPrice: 0,
      unit: "Gói",
      active: true,
      taskCategoryId: "",
      billingCycles: ["THANG"],
      vatPercent: 8,
    });
    setFormTab("info");
    setShowForm(true);
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await saveServiceCatalogItemAction(editingItem?.id || null, formData);
      if (res.success && res.data) {
        displaySuccess("Lưu thông tin dịch vụ thành công!");
        // Update local list
        const newItem: ServiceCatalogItem = {
          id: editingItem?.id || res.data.id,
          ...formData,
          disabledStageIds: editingItem?.disabledStageIds ?? [],
          disabledTemplateIds: editingItem?.disabledTemplateIds ?? [],
          taskCategory: taskCategories.find(c => c.id === formData.taskCategoryId) || null,
        };

        if (editingItem) {
          setServices(services.map(s => s.id === editingItem.id ? newItem : s));
        } else {
          setServices([newItem, ...services]);
        }
        setShowForm(false);
      } else {
        displayError(res.error || "Gặp lỗi khi lưu dịch vụ.");
      }
    });
  };

  const handleDeleteService = async (id: string, code: string) => {
    if (!confirm(`Bạn chắc chắn muốn xóa dịch vụ [${code}]? Hành động này không thể hoàn tác.`)) return;
    startTransition(async () => {
      const res = await deleteServiceCatalogItemAction(id);
      if (res.success) {
        displaySuccess("Xóa dịch vụ thành công!");
        setServices(services.filter(s => s.id !== id));
        if (editingItem?.id === id) setShowForm(false);
      } else {
        displayError(res.error || "Không thể xóa dịch vụ.");
      }
    });
  };

  const handleToggleActive = async (id: string, currentStatus: boolean) => {
    startTransition(async () => {
      const newStatus = !currentStatus;
      const res = await setServiceCatalogActiveAction(id, newStatus);
      if (res.success) {
        setServices(services.map(s => s.id === id ? { ...s, active: newStatus } : s));
        displaySuccess(newStatus ? "Đã kích hoạt dịch vụ" : "Đã tạm dừng dịch vụ");
      } else {
        displayError(res.error || "Không thể cập nhật trạng thái.");
      }
    });
  };

  // Per-service SOP toggle handlers
  const handleToggleStage = (stageId: string) => {
    if (!editingItem) return;
    const isDisabled = localDisabledStageIds.includes(stageId);
    const newDisabled = isDisabled
      ? localDisabledStageIds.filter(id => id !== stageId)
      : [...localDisabledStageIds, stageId];
    setLocalDisabledStageIds(newDisabled);
    // Optimistic + server sync
    startTransition(async () => {
      const res = await toggleServiceStageAction(editingItem.id, stageId, !isDisabled);
      if (res.success) {
        setServices(services.map(s =>
          s.id === editingItem.id
            ? { ...s, disabledStageIds: newDisabled }
            : s
        ));
      } else {
        // Revert on failure
        setLocalDisabledStageIds(localDisabledStageIds);
        displayError(res.error || "Lỗi cập nhật giai đoạn");
      }
    });
  };

  const handleToggleTemplate = (templateId: string) => {
    if (!editingItem) return;
    const isDisabled = localDisabledTemplateIds.includes(templateId);
    const newDisabled = isDisabled
      ? localDisabledTemplateIds.filter(id => id !== templateId)
      : [...localDisabledTemplateIds, templateId];
    setLocalDisabledTemplateIds(newDisabled);
    startTransition(async () => {
      const res = await toggleServiceTemplateAction(editingItem.id, templateId, !isDisabled);
      if (res.success) {
        setServices(services.map(s =>
          s.id === editingItem.id
            ? { ...s, disabledTemplateIds: newDisabled }
            : s
        ));
      } else {
        setLocalDisabledTemplateIds(localDisabledTemplateIds);
        displayError(res.error || "Lỗi cập nhật đầu việc");
      }
    });
  };

  // SOP Inline Management functions
  const filteredStages = allStages.filter(s => s.categoryId === formData.taskCategoryId);
  const activeStageId = sopStageTab || filteredStages[0]?.id || "";
  const filteredTemplates = allTemplates.filter(t => t.stageId === activeStageId);

  const handleSaveStage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.taskCategoryId) return;

    startTransition(async () => {
      const res = await saveTaskStageAction(
        editingStageId,
        {
          ...stageForm,
          categoryId: formData.taskCategoryId,
        }
      );
      if (res.success) {
        displaySuccess("Lưu giai đoạn thành công!");
        setEditingStageId(null);
        // Refresh page or simulate
        window.location.reload();
      } else {
        displayError(res.error || "Lỗi lưu giai đoạn");
      }
    });
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.taskCategoryId || !activeStageId) return;

    startTransition(async () => {
      const res = await saveTaskTemplateAction(
        editingTemplateId,
        {
          ...templateForm,
          categoryId: formData.taskCategoryId,
          stageId: activeStageId,
        }
      );
      if (res.success) {
        displaySuccess("Lưu đầu việc chuẩn thành công!");
        setEditingTemplateId(null);
        window.location.reload();
      } else {
        displayError(res.error || "Lỗi lưu đầu việc chuẩn");
      }
    });
  };

  const handleToggleTemplateReview = (template: TaskTemplate) => {
    startTransition(async () => {
      const res = await saveTaskTemplateAction(template.id, {
        code: template.code,
        name: template.name,
        groupCode: template.groupCode,
        stageId: template.stageId,
        categoryId: template.categoryId,
        isRequiredDefault: template.isRequiredDefault,
        isGate: template.isGate,
        requiresReview: !template.requiresReview,
        benchmarkHours: template.benchmarkHours,
        appliesWhen: template.appliesWhen,
        sortOrder: template.sortOrder,
        active: template.active,
      });
      if (res.success) {
        displaySuccess(template.requiresReview ? "Đã tắt duyệt QC cho đầu việc" : "Đã bật duyệt QC cho đầu việc");
        window.location.reload();
      } else displayError(res.error || "Không thể cập nhật yêu cầu duyệt QC");
    });
  };

  const handleToggleGateConfig = async (catId: string, currentVal: boolean) => {
    startTransition(async () => {
      const res = await setCategoryGateEnabledAction(catId, !currentVal);
      if (res.success) {
        displaySuccess("Cập nhật cơ chế Cửa khóa thành công!");
        window.location.reload();
      } else {
        displayError(res.error || "Lỗi cập nhật Cửa khóa");
      }
    });
  };

  // Filter & Search
  const filteredServices = services.filter((s) => {
    const matchesSearch =
      s.code.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (s.description && s.description.toLowerCase().includes(searchTerm.toLowerCase()));
    const matchesCategory =
      selectedFilterCategory === "All" || s.category === selectedFilterCategory;
    return matchesSearch && matchesCategory;
  });

  const currencyFormat = (num: number) => {
    return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(num);
  };

  return (
    <div data-settings-full-width className="min-w-0 space-y-6">
      {/* Messages */}
      {successMsg && (
        <div role="status" className="fixed top-4 right-4 z-[60] flex max-w-[calc(100vw-2rem)] items-center gap-2.5 px-4 py-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/50  animate-in fade-in slide-in-from-top-4 duration-300">
          <Check className="h-4.5 w-4.5 shrink-0" />
          <span className="text-xs font-semibold">{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="fixed top-4 right-4 z-[60] flex max-w-[calc(100vw-2rem)] items-center gap-2.5 px-4 py-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-900/50  animate-in fade-in slide-in-from-top-4 duration-300">
          <AlertTriangle className="h-4.5 w-4.5 shrink-0" />
          <span className="text-xs font-semibold">{errorMsg}</span>
        </div>
      )}

      <header className="flex flex-col items-start justify-between gap-4 border-b border-zinc-200 pb-4 dark:border-zinc-800 md:flex-row md:items-center">
        <div className="flex items-center gap-3">
          <Package className="h-5 w-5 text-zinc-500" />
          <div>
            <h1 className="text-base font-extrabold text-zinc-900 dark:text-zinc-50">Danh mục dịch vụ mở</h1>
            <p className="text-xs text-zinc-500">Cấu hình bảng giá dịch vụ động và liên kết trực tiếp quy trình SOP vận hành</p>
          </div>
        </div>

        <button
          onClick={handleCreateClick}
          className={erpButtonClass("primary", "sm")}
        >
          <Plus className="h-4 w-4 transition-transform group-hover:rotate-90" />
          Thêm dịch vụ mới
        </button>
      </header>

      <div className="min-w-0 space-y-6">
        {/* Main List Column */}
        <div className="min-w-0 space-y-6">
          {/* Filters card */}
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4  space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              {/* Search input */}
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
                <input
                  type="text"
                  placeholder="Tìm kiếm theo mã, tên dịch vụ hoặc mô tả..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 text-xs bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 dark:text-zinc-200"
                />
              </div>

              {/* Reset filter button */}
              {(searchTerm || selectedFilterCategory !== "All") && (
                <button
                  onClick={() => {
                    setSearchTerm("");
                    setSelectedFilterCategory("All");
                  }}
                  className="px-3 py-2 text-xs font-semibold text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-900 rounded-lg transition-colors border border-transparent hover:border-zinc-200 dark:hover:border-zinc-800"
                >
                  Xóa bộ lọc
                </button>
              )}
            </div>

            {/* Category Filter Tabs */}
            <div className="flex flex-wrap gap-1.5">
              <button
                onClick={() => setSelectedFilterCategory("All")}
                className={cn(
                  "rounded-md border-2 px-3 py-1.5 text-xs font-bold transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30",
                  selectedFilterCategory === "All"
                    ? "border-brand-600 bg-brand-600 text-white hover:border-brand-700 hover:bg-brand-700"
                    : "border-transparent bg-transparent text-zinc-600 hover:bg-zinc-50 dark:text-zinc-400 dark:hover:bg-zinc-900"
                )}
              >
                Tất cả ({services.length})
              </button>
              {SERVICE_CATEGORIES.map((cat) => {
                const count = services.filter((s) => s.category === cat).length;
                return (
                  <button
                    key={cat}
                    onClick={() => setSelectedFilterCategory(cat)}
                    className={cn(
                      "rounded-md border-2 px-3 py-1.5 text-xs font-bold transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30",
                      selectedFilterCategory === cat
                        ? "border-brand-600 bg-brand-600 text-white hover:border-brand-700 hover:bg-brand-700"
                        : "border-transparent bg-transparent text-zinc-600 hover:bg-zinc-50 dark:text-zinc-400 dark:hover:bg-zinc-900"
                    )}
                  >
                    {cat} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          {/* List Table */}
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950  overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1000px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-150 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 text-[10px] font-bold text-zinc-400 tracking-wider">
                    <th className="py-3 px-4 w-[12%]">Mã dịch vụ</th>
                    <th className="py-3 px-4">Tên dịch vụ</th>
                    <th className="py-3 px-4 w-[12%] text-right">Giá bán</th>
                    <th className="py-3 px-4 w-[18%]">Quy trình SOP liên kết</th>
                    <th className="py-3 px-4 w-[12%] text-center">Trạng thái</th>
                    <th className="py-3 px-4 w-[10%] text-center">Hành động</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                  {filteredServices.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-zinc-400 text-xs">
                        Không tìm thấy dịch vụ nào phù hợp với bộ lọc
                      </td>
                    </tr>
                  ) : (
                    filteredServices.map((s) => (
                      <tr
                        key={s.id}
                        onClick={() => handleEditClick(s)}
                        className={cn(
                          "text-xs hover:bg-zinc-50/60 dark:hover:bg-zinc-900/40 transition-colors duration-150 cursor-pointer group",
                          editingItem?.id === s.id && "bg-brand-50/30 dark:bg-brand-950/10"
                        )}
                      >
                        {/* Code */}
                        <td className="whitespace-nowrap py-3.5 px-4 font-bold text-brand-600 dark:text-brand-400">
                          {s.code}
                        </td>
                        {/* Name & Category */}
                        <td className="py-3.5 px-4 space-y-1">
                          <span className="font-semibold text-zinc-800 dark:text-zinc-200 block group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors">
                            {s.name}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span
                              className={cn(
                                "inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold border",
                                CATEGORY_COLORS[s.category] || CATEGORY_COLORS["Văn phòng"]
                              )}
                            >
                              {s.category}
                            </span>
                            {s.unit && (
                              <span className="text-[9px] text-zinc-400">ĐVT: {s.unit}</span>
                            )}
                          </div>
                        </td>
                        {/* Price */}
                        <td className="whitespace-nowrap py-3.5 px-4 text-right font-bold text-zinc-700 dark:text-zinc-300">
                          {currencyFormat(s.basePrice)}
                        </td>
                        {/* Linked SOP */}
                        <td className="py-3.5 px-4" onClick={(e) => e.stopPropagation()}>
                          {s.taskCategory ? (
                            <button
                              onClick={() => handleEditClick(s, "sop")}
                              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border-2 border-indigo-600 bg-indigo-600 px-2.5 py-1 text-[10px] font-bold text-white transition-colors hover:border-indigo-700 hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30 cursor-pointer"
                              title="Cấu hình giai đoạn và đầu việc chuẩn của quy trình"
                            >
                              <Layers className="h-3.5 w-3.5 shrink-0" />
                              Cấu hình Quy trình SOP
                            </button>
                          ) : (
                            <button
                              onClick={() => handleEditClick(s, "info")}
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border-2 border-orange-500 bg-orange-500 px-2.5 py-1 text-[10px] font-bold text-white transition-colors hover:border-orange-600 hover:bg-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/30 cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5 shrink-0 animate-bounce" />
                              Liên kết SOP
                            </button>
                          )}
                        </td>
                        {/* Status Toggle */}
                        <td
                          className="py-3.5 px-4 text-center"
                          onClick={(e) => e.stopPropagation()} // Prevent opening editor
                        >
                          <button
                            onClick={() => handleToggleActive(s.id, s.active)}
                            disabled={isPending}
                            className={cn(
                              "inline-flex items-center whitespace-nowrap rounded-md border-2 px-2.5 py-1 text-[10px] font-bold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30 disabled:cursor-not-allowed disabled:opacity-60",
                              s.active
                                ? "border-emerald-600 bg-emerald-600 hover:border-emerald-700 hover:bg-emerald-700"
                                : "border-orange-500 bg-orange-500 hover:border-orange-600 hover:bg-orange-600"
                            )}
                          >
                            {s.active ? "Đang chạy" : "Tạm dừng"}
                          </button>
                        </td>
                        {/* Actions */}
                        <td
                          className="py-3.5 px-4 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-center gap-1">
                            <button
                              onClick={() => handleEditClick(s)}
                              className="p-1 text-zinc-500 hover:text-brand-600 dark:hover:text-brand-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 rounded-lg transition-colors"
                              title="Chỉnh sửa"
                            >
                              <Edit className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => handleDeleteService(s.id, s.code)}
                              disabled={isPending}
                              className="p-1 text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 rounded-lg transition-colors"
                              title="Xóa"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Editor overlays the list so opening it never compresses table columns. */}
        <Sheet open={showForm} onOpenChange={setShowForm}>
          <SheetContent hideClose aria-describedby="service-editor-description" className="flex flex-col overflow-hidden">
            {/* Panel Header */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-zinc-200 p-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-2">
                <Settings className="h-5 w-5 shrink-0 text-zinc-500" />
                <div className="min-w-0">
                  <SheetTitle className="break-words">
                    {editingItem ? `Sửa dịch vụ: ${formData.code}` : "Tạo dịch vụ mới"}
                  </SheetTitle>
                  <p id="service-editor-description" className="text-xs text-zinc-500">Cấu hình tham số dịch vụ mở rộng</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Đóng biểu mẫu dịch vụ"
                onClick={() => setShowForm(false)}
                className="shrink-0 rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-50 hover:text-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4 sm:p-6">
            {/* Panel Tabs */}
            {formData.taskCategoryId && (
              <div className="flex border-b border-zinc-100 dark:border-zinc-900 gap-1.5 p-1 bg-zinc-50 dark:bg-zinc-900 rounded-lg">
                <button
                  onClick={() => setFormTab("info")}
                  className={cn(
                    "flex-1 text-center py-2 text-xs font-bold rounded-lg transition-colors border",
                    formTab === "info"
                      ? "bg-white dark:bg-zinc-950 text-brand-700 dark:text-brand-400 border-zinc-200/50 dark:border-zinc-800 "
                      : "text-zinc-500 border-transparent hover:text-zinc-800 dark:hover:text-zinc-200"
                  )}
                >
                  Thông tin dịch vụ
                </button>
                <button
                  onClick={() => setFormTab("sop")}
                  className={cn(
                    "flex-1 text-center py-2 text-xs font-bold rounded-lg transition-colors border",
                    formTab === "sop"
                      ? "bg-white dark:bg-zinc-950 text-brand-700 dark:text-brand-400 border-zinc-200/50 dark:border-zinc-800 "
                      : "text-zinc-500 border-transparent hover:text-zinc-800 dark:hover:text-zinc-200"
                  )}
                >
                  Quy trình SOP
                </button>
              </div>
            )}

            {/* Info Tab Form */}
            {formTab === "info" && (
              <form onSubmit={handleSaveService} className="space-y-4">
                {/* Code & Category */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-zinc-400 tracking-wider block">
                      MÃ DỊCH VỤ <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="VD: LEG-002"
                      value={formData.code}
                      onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                      className="w-full px-3 py-2 text-xs bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 dark:text-zinc-200"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-zinc-400 tracking-wider block">
                      PHÂN LOẠI <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={formData.category}
                      onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                      className="w-full px-3 py-2 text-xs bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 dark:text-zinc-200"
                    >
                      {SERVICE_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Name */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-zinc-400 tracking-wider block">
                    TÊN DỊCH VỤ <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Tên đầy đủ dịch vụ..."
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="w-full px-3 py-2 text-xs bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 dark:text-zinc-200"
                  />
                </div>

                {/* Description */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-zinc-400 tracking-wider block">
                    MÔ TẢ CHI TIẾT
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Mô tả phạm vi dịch vụ..."
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    className="w-full px-3 py-2 text-xs bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 dark:text-zinc-200 resize-none"
                  />
                </div>

                {/* Base price, Unit */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-zinc-400 tracking-wider block">
                      GIÁ BÁN (VND) <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="number"
                      required
                      min={0}
                      value={formData.basePrice || ""}
                      onChange={(e) => setFormData({ ...formData, basePrice: Number(e.target.value) })}
                      className="w-full px-3 py-2 text-xs bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 dark:text-zinc-200"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-zinc-400 tracking-wider block">
                      ĐƠN VỊ TÍNH <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={formData.unit}
                      onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                      className="w-full px-3 py-2 text-xs bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 dark:text-zinc-200"
                    >
                      {SERVICE_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Cost price & VAT */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-zinc-400 tracking-wider block">
                      GIÁ VỐN (VND)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={formData.costPrice || ""}
                      onChange={(e) => setFormData({ ...formData, costPrice: Number(e.target.value) })}
                      className="w-full px-3 py-2 text-xs bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 dark:text-zinc-200"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-zinc-400 tracking-wider block">
                      THUẾ VAT (%)
                    </label>
                    <select
                      value={formData.vatPercent}
                      onChange={(e) => setFormData({ ...formData, vatPercent: Number(e.target.value) })}
                      className="w-full px-3 py-2 text-xs bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 dark:text-zinc-200"
                    >
                      <option value={0}>0%</option>
                      <option value={8}>8%</option>
                      <option value={10}>10%</option>
                    </select>
                  </div>
                </div>

                {/* Linked SOP Category dropdown */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[10px] font-bold text-zinc-400 tracking-wider block">
                      QUY TRÌNH SOP LIÊN KẾT
                    </label>
                    {!showNewCategoryForm && (
                      <button
                        type="button"
                        onClick={() => setShowNewCategoryForm(true)}
                        className="text-[9px] font-bold text-brand-600 hover:text-brand-500"
                      >
                        + Tạo quy trình SOP mới
                      </button>
                    )}
                  </div>

                  {showNewCategoryForm ? (
                    <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 space-y-2.5">
                      <div className="text-[10px] font-bold text-zinc-700 dark:text-zinc-300">Tạo quy trình SOP mới</div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="space-y-1">
                          <label className="text-[9px] font-bold text-zinc-400 block">Mã (VD: LEG)</label>
                          <input
                            type="text"
                            required
                            placeholder="Mã quy trình"
                            value={newCategoryData.code}
                            onChange={(e) => setNewCategoryData({ ...newCategoryData, code: e.target.value })}
                            className="w-full px-2 py-1 text-xs bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg dark:text-zinc-200"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[9px] font-bold text-zinc-400 block">Tên quy trình</label>
                          <input
                            type="text"
                            required
                            placeholder="Tên quy trình"
                            value={newCategoryData.name}
                            onChange={(e) => setNewCategoryData({ ...newCategoryData, name: e.target.value })}
                            className="w-full px-2 py-1 text-xs bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg dark:text-zinc-200"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setShowNewCategoryForm(false);
                            setNewCategoryData({ name: "", code: "" });
                          }}
                          className="px-2 py-1 text-[9px] font-bold text-zinc-500 hover:bg-zinc-150 rounded-lg"
                        >
                          Hủy
                        </button>
                        <button
                          type="button"
                          onClick={handleCreateCategory}
                          disabled={isPending}
                          className="px-3.5 py-1 text-[9px] font-bold text-white bg-brand-600 hover:bg-brand-500 rounded-lg"
                        >
                          Tạo
                        </button>
                      </div>
                    </div>
                  ) : (
                    <select
                      value={formData.taskCategoryId}
                      onChange={(e) => setFormData({ ...formData, taskCategoryId: e.target.value })}
                      className="w-full px-3 py-2 text-xs bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 dark:text-zinc-200"
                    >
                      <option value="">-- Không liên kết quy trình SOP --</option>
                      {categoriesList.map((tc) => (
                        <option key={tc.id} value={tc.id}>
                          {tc.name} ({tc.code})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Active Checkbox */}
                <div className="flex items-center gap-2 pt-2">
                  <input
                    type="checkbox"
                    id="service-active"
                    checked={formData.active}
                    onChange={(e) => setFormData({ ...formData, active: e.target.checked })}
                    className="h-4 w-4 text-brand-600 focus:ring-brand-500 border-zinc-300 rounded"
                  />
                  <label htmlFor="service-active" className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 select-none">
                    Kích hoạt dịch vụ kinh doanh
                  </label>
                </div>

                {/* Submit button */}
                <button
                  type="submit"
                  disabled={isPending}
                  className={erpButtonClass("primary", "sm", "w-full")}
                >
                  {isPending ? "Đang xử lý..." : "Lưu thông tin dịch vụ"}
                </button>
              </form>
            )}

            {/* SOP Tab Form (Inline Stage/Step management) */}
            {formTab === "sop" && formData.taskCategoryId && (
              <div className="space-y-6 animate-in fade-in duration-200">
                {/* Process Context Info Card */}
                <div className="p-3 bg-brand-50/50 dark:bg-brand-950/20 border border-brand-200/50 dark:border-brand-900/30 rounded-lg space-y-1">
                  <p className="text-[9px] font-bold text-brand-700 dark:text-brand-400 uppercase tracking-wider flex items-center gap-1">
                    <Layers className="h-3.5 w-3.5 animate-spin-slow" /> Quy trình chuẩn của dịch vụ
                  </p>
                  <p className="text-[11px] font-bold text-zinc-800 dark:text-zinc-150">
                    {formData.code} - {formData.name}
                  </p>
                  <p className="text-[10px] text-zinc-500 leading-relaxed">
                    Đang liên kết với: <span className="font-bold text-zinc-700 dark:text-zinc-200">{taskCategories.find(tc => tc.id === formData.taskCategoryId)?.name}</span>. Những thay đổi dưới đây sẽ áp dụng khi sinh việc cho khách hàng của dịch vụ này.
                  </p>
                </div>
                {/* Gate Config section */}
                <div className="flex items-center justify-between p-3 rounded-lg bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200/50 dark:border-indigo-900/30">
                  <div className="space-y-0.5">
                    <span className="text-[10px] font-bold text-indigo-700 dark:text-indigo-400 block tracking-wider">
                      CƠ CHẾ CỬA KHÓA (GATE)
                    </span>
                    <span className="text-[9px] text-zinc-500 dark:text-zinc-400 block leading-tight">
                      Khóa các bước sau khi cửa chưa phê duyệt
                    </span>
                  </div>
                  <button
                    onClick={() =>
                      handleToggleGateConfig(
                        formData.taskCategoryId,
                        gateConfig.perCategory[formData.taskCategoryId] ?? false
                      )
                    }
                    disabled={isPending}
                    className={cn(
                      "flex items-center gap-1 px-2.5 py-1 text-[9px] font-bold border rounded-lg transition-colors cursor-pointer",
                      gateConfig.perCategory[formData.taskCategoryId]
                        ? "bg-indigo-600 border-indigo-600 text-white"
                        : "bg-white border-zinc-200 text-zinc-600 dark:bg-zinc-950 dark:border-zinc-800 dark:text-zinc-400"
                    )}
                  >
                    {gateConfig.perCategory[formData.taskCategoryId] ? (
                      <>
                        <Lock className="h-3 w-3" />
                        Đang khóa
                      </>
                    ) : (
                      <>
                        <Unlock className="h-3 w-3" />
                        Mở khóa
                      </>
                    )}
                  </button>
                </div>

                {/* Stages selector */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-zinc-400 tracking-wider block">
                      CÁC GIAI ĐOẠN ({filteredStages.length})
                    </span>
                    <button
                      onClick={() => {
                        setEditingStageId(null);
                        setStageForm({ name: "", order: filteredStages.length, active: true });
                      }}
                      className="text-[9px] font-bold text-brand-600 hover:text-brand-500 inline-flex items-center gap-0.5"
                    >
                      <Plus className="h-3.5 w-3.5" /> Thêm Giai đoạn
                    </button>
                  </div>

                  {/* Stage Form Inline */}
                  {(editingStageId !== null || !sopStageTab) && (
                    <form
                      onSubmit={handleSaveStage}
                      className="p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg space-y-2.5"
                    >
                      <div className="space-y-1">
                        <label className="text-[9px] font-bold text-zinc-400 tracking-wider block">
                          TÊN GIAI ĐOẠN
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="VD: Giai đoạn 1: Chuẩn bị"
                          value={stageForm.name}
                          onChange={(e) => setStageForm({ ...stageForm, name: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg focus:outline-none dark:text-zinc-200"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            placeholder="Thứ tự"
                            value={stageForm.order}
                            onChange={(e) =>
                              setStageForm({ ...stageForm, order: Number(e.target.value) })
                            }
                            className="w-16 px-2 py-1 text-xs bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg dark:text-zinc-200"
                          />
                          <span className="text-[9px] text-zinc-400 font-semibold">Thứ tự</span>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingStageId(null)}
                            className="px-2 py-1.5 text-[9px] font-bold text-zinc-500 hover:bg-zinc-150 rounded-lg"
                          >
                            Hủy
                          </button>
                          <button
                            type="submit"
                            disabled={isPending}
                            className="px-3.5 py-1.5 text-[9px] font-bold text-white bg-brand-600 hover:bg-brand-500 rounded-lg"
                          >
                            Lưu
                          </button>
                        </div>
                      </div>
                    </form>
                  )}

                  {/* Stage Badges Select */}
                  <div className="flex flex-wrap gap-1.5">
                    {filteredStages.map((st) => {
                      const isStageDisabled = localDisabledStageIds.includes(st.id);
                      return (
                        <div
                          key={st.id}
                          className={cn(
                            "flex items-center rounded-lg border transition-all overflow-hidden",
                            activeStageId === st.id
                              ? "bg-brand-50 dark:bg-brand-950/30 border-brand-200/50 dark:border-brand-900/50"
                              : "bg-white border-zinc-200 dark:bg-zinc-950 dark:border-zinc-800",
                            isStageDisabled && "opacity-50"
                          )}
                        >
                          <button
                            onClick={() => setSopStageTab(st.id)}
                            className={cn(
                              "px-2.5 py-1 text-[10px] font-bold transition-all",
                              activeStageId === st.id
                                ? "text-brand-700 dark:text-brand-400"
                                : "text-zinc-500 hover:bg-zinc-50 dark:hover:bg-zinc-900"
                            )}
                          >
                            {st.name}
                          </button>
                          {/* Edit */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingStageId(st.id);
                              setStageForm({ name: st.name, order: st.order, active: st.active });
                            }}
                            className="px-1 py-1 text-[9px] text-zinc-400 hover:text-brand-600"
                            title="Sửa giai đoạn"
                          >
                            ✏️
                          </button>
                          {/* Toggle bật/tắt cho dịch vụ này */}
                          {editingItem && (
                            <button
                              onClick={(e) => { e.stopPropagation(); handleToggleStage(st.id); }}
                              disabled={isPending}
                              title={isStageDisabled ? "Bật giai đoạn cho dịch vụ này" : "Tắt giai đoạn cho dịch vụ này"}
                              className={cn(
                                "px-2 py-1 text-[9px] font-bold border-l transition-colors",
                                isStageDisabled
                                  ? "text-zinc-400 bg-zinc-50 dark:bg-zinc-900 hover:text-emerald-600 dark:hover:text-emerald-400 border-zinc-200 dark:border-zinc-800"
                                  : "text-emerald-600 dark:text-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/20 hover:text-rose-600 dark:hover:text-rose-400 border-emerald-200/50 dark:border-emerald-900/30"
                              )}
                            >
                              {isStageDisabled ? "Tắt" : "Bật"}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Steps / Templates list */}
                {activeStageId && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-t border-zinc-100 dark:border-zinc-900 pt-3">
                      <span className="text-[10px] font-bold text-zinc-400 tracking-wider block">
                        ĐẦU VIỆC CHUẨN CỦA GIAI ĐOẠN
                      </span>
                      <button
                        onClick={() => {
                          setEditingTemplateId(null);
                          setTemplateForm({
                            code: "",
                            name: "",
                            groupCode: "AC",
                            isRequiredDefault: true,
                            isGate: false,
                            requiresReview: false,
                            benchmarkHours: 1.0,
                            appliesWhen: "always",
                            sortOrder: filteredTemplates.length * 10,
                            active: true,
                          });
                        }}
                        className="text-[9px] font-bold text-brand-600 hover:text-brand-500 inline-flex items-center gap-0.5"
                      >
                        <Plus className="h-3.5 w-3.5" /> Thêm Đầu việc
                      </button>
                    </div>

                    {/* Step Editor Inline */}
                    {(editingTemplateId !== null || filteredTemplates.length === 0) && (
                      <form
                        onSubmit={handleSaveTemplate}
                        className="p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg space-y-2.5"
                      >
                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <label className="text-[9px] font-bold text-zinc-400 tracking-wider block">
                              MÃ ĐẦU VIỆC
                            </label>
                            <input
                              type="text"
                              required
                              placeholder="VD: ACC-01"
                              value={templateForm.code}
                              onChange={(e) =>
                                setTemplateForm({ ...templateForm, code: e.target.value })
                              }
                              className="w-full px-2 py-1 text-xs bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg dark:text-zinc-200"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[9px] font-bold text-zinc-400 tracking-wider block">
                              BỘ PHẬN PHỤ TRÁCH
                            </label>
                            <select
                              value={templateForm.groupCode}
                              onChange={(e) =>
                                setTemplateForm({ ...templateForm, groupCode: e.target.value })
                              }
                              className="w-full px-2 py-1.5 text-xs bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg dark:text-zinc-200"
                            >
                              <option value="AC">Kế toán (AC)</option>
                              <option value="KS">Kiểm soát (KS)</option>
                              <option value="TA">Thuế (TA)</option>
                              <option value="RS">Rà soát (RS)</option>
                            </select>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[9px] font-bold text-zinc-400 tracking-wider block">
                            TÊN ĐẦU VIỆC CHUẨN
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="Thu thập hóa đơn..."
                            value={templateForm.name}
                            onChange={(e) =>
                              setTemplateForm({ ...templateForm, name: e.target.value })
                            }
                            className="w-full px-2 py-1 text-xs bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg dark:text-zinc-200"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <label className="text-[9px] font-bold text-zinc-400 tracking-wider block">
                              GIỜ CHUẨN (H)
                            </label>
                            <input
                              type="number"
                              step="0.1"
                              value={templateForm.benchmarkHours}
                              onChange={(e) =>
                                setTemplateForm({
                                  ...templateForm,
                                  benchmarkHours: Number(e.target.value),
                                })
                              }
                              className="w-full px-2 py-1 text-xs bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg dark:text-zinc-200"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[9px] font-bold text-zinc-400 tracking-wider block">
                              ĐIỀU KIỆN ÁP DỤNG
                            </label>
                            <select
                              value={templateForm.appliesWhen}
                              onChange={(e) =>
                                setTemplateForm({ ...templateForm, appliesWhen: e.target.value })
                              }
                              className="w-full px-2 py-1.5 text-xs bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg dark:text-zinc-200"
                            >
                              <option value="always">Luôn áp dụng</option>
                              <option value="monthly">Theo tháng</option>
                              <option value="quarterly">Theo quý</option>
                            </select>
                          </div>
                        </div>

                        <div className="flex gap-4 pt-1">
                          <label className="flex items-center gap-1 text-[9px] font-bold text-zinc-500">
                            <input
                              type="checkbox"
                              checked={templateForm.isGate}
                              onChange={(e) =>
                                setTemplateForm({ ...templateForm, isGate: e.target.checked })
                              }
                              className="rounded border-zinc-300"
                            />
                            Là Cửa khóa (Gate)
                          </label>

                          <label className="flex items-center gap-1 text-[9px] font-bold text-zinc-500">
                            <input
                              type="checkbox"
                              checked={templateForm.isRequiredDefault}
                              onChange={(e) =>
                                setTemplateForm({
                                  ...templateForm,
                                  isRequiredDefault: e.target.checked,
                                })
                              }
                              className="rounded border-zinc-300"
                            />
                            Bắt buộc mặc định
                          </label>

                          <label className="flex items-center gap-1 text-[9px] font-bold text-purple-700 dark:text-purple-300">
                            <input
                              type="checkbox"
                              checked={templateForm.requiresReview}
                              onChange={(e) =>
                                setTemplateForm({ ...templateForm, requiresReview: e.target.checked })
                              }
                              className="rounded border-zinc-300"
                            />
                            Bắt buộc duyệt QC
                          </label>
                        </div>

                        <div className="flex justify-end gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => setEditingTemplateId(null)}
                            className="px-2 py-1.5 text-[9px] font-bold text-zinc-500 hover:bg-zinc-150 rounded-lg"
                          >
                            Hủy
                          </button>
                          <button
                            type="submit"
                            disabled={isPending}
                            className="px-3.5 py-1.5 text-[9px] font-bold text-white bg-brand-600 hover:bg-brand-500 rounded-lg"
                          >
                            Lưu đầu việc
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Step Templates List View */}
                    <div className="space-y-1.5 max-h-[300px] overflow-y-auto pr-1">
                      {filteredTemplates.map((t) => {
                        const isTemplateDisabled = localDisabledTemplateIds.includes(t.id);
                        return (
                          <div
                            key={t.id}
                            className={cn(
                              "flex items-center justify-between p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 transition-all group",
                              isTemplateDisabled && "opacity-50"
                            )}
                          >
                            <div
                              className="flex-1 cursor-pointer"
                              onClick={() => {
                                setEditingTemplateId(t.id);
                                setTemplateForm({
                                  code: t.code,
                                  name: t.name,
                                  groupCode: t.groupCode,
                                  isRequiredDefault: t.isRequiredDefault,
                                  isGate: t.isGate,
                                  requiresReview: t.requiresReview,
                                  benchmarkHours: t.benchmarkHours,
                                  appliesWhen: t.appliesWhen,
                                  sortOrder: t.sortOrder,
                                  active: t.active,
                                });
                              }}
                            >
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[10px] font-bold text-brand-600 dark:text-brand-400">
                                    {t.code}
                                  </span>
                                  <span className="text-[9px] px-1 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded font-bold text-zinc-500 text-center">
                                    {t.groupCode}
                                  </span>
                                  {t.isGate && (
                                    <span className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[8px] font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/20 dark:text-amber-400 dark:border-amber-900/30">
                                      🚨 Gate
                                    </span>
                                  )}
                                  {t.requiresReview && (
                                    <span className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[8px] font-bold bg-purple-50 text-purple-700 border border-purple-200 dark:bg-purple-950/20 dark:text-purple-300 dark:border-purple-900/30">
                                      ✓ QC
                                    </span>
                                  )}
                                </div>
                                <span className="text-[11px] font-semibold text-zinc-800 dark:text-zinc-200 block group-hover:text-brand-600 transition-colors">
                                  {t.name}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[9px] text-zinc-400 font-bold">{t.benchmarkHours}h</span>
                              <button
                                type="button"
                                onClick={(event) => { event.stopPropagation(); handleToggleTemplateReview(t); }}
                                disabled={isPending}
                                title={t.requiresReview ? "Tắt bắt buộc duyệt QC" : "Bật bắt buộc duyệt QC"}
                                className={cn(
                                  "rounded-md border px-2 py-0.5 text-[9px] font-bold transition-colors",
                                  t.requiresReview
                                    ? "border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-800 dark:bg-purple-950/30 dark:text-purple-300"
                                    : "border-zinc-200 bg-zinc-50 text-zinc-400 hover:border-purple-200 hover:text-purple-600 dark:border-zinc-800 dark:bg-zinc-900"
                                )}
                              >
                                {t.requiresReview ? "QC: Bật" : "QC: Tắt"}
                              </button>
                              {/* Toggle bật/tắt đầu việc cho dịch vụ này */}
                              {editingItem && (
                                <button
                                  onClick={() => handleToggleTemplate(t.id)}
                                  disabled={isPending}
                                  title={isTemplateDisabled ? "Bật đầu việc" : "Tắt đầu việc"}
                                  className={cn(
                                    "px-2 py-0.5 rounded-md text-[9px] font-bold border transition-colors cursor-pointer",
                                    isTemplateDisabled
                                      ? "bg-zinc-50 border-zinc-200 text-zinc-400 hover:bg-emerald-50 hover:text-emerald-600 hover:border-emerald-200 dark:bg-zinc-900 dark:border-zinc-800"
                                      : "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 dark:bg-emerald-950/20 dark:border-emerald-900/30 dark:text-emerald-400"
                                  )}
                                >
                                  {isTemplateDisabled ? "Tắt" : "Bật"}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </div>
  );
}
