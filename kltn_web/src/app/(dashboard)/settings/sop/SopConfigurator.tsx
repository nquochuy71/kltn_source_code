"use client";

import { useState, useTransition } from "react";
import { 
  Settings, 
  Edit, AlertTriangle, 
  CheckCircle,
  Plus, ChevronDown, ChevronRight, Lock, Unlock,
  Layers, FolderOpen, AlertCircle
} from "lucide-react";
import { 
  saveTaskCategoryAction, 
  saveTaskStageAction, 
  saveTaskTemplateAction,
  setGateEnabledAction,
  setCategoryGateEnabledAction,
  toggleStageEnforceGateAction,
} from "@/modules/ops/actions";
import { cn } from "@/lib/utils";

type TaskCategory = {
  id: string;
  name: string;
  code: string;
  order: number;
  active: boolean;
};

type TaskStage = {
  id: string;
  name: string;
  order: number;
  active: boolean;
  enforcePrevGate: boolean;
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

interface SopConfiguratorProps {
  categories: TaskCategory[];
  stages: TaskStage[];
  templates: TaskTemplate[];
  gateConfig: {
    enabled: boolean;
    perCategory: Record<string, boolean>;
  };
}

// A premium toggle switch component
function Toggle({ 
  on, 
  disabled, 
  onClick, 
  title 
}: { 
  on: boolean; 
  disabled?: boolean; 
  onClick: () => void; 
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cn(
        "relative h-5 w-9 shrink-0 rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 dark:focus:ring-offset-zinc-950",
        on ? "bg-brand-500" : "bg-zinc-300 dark:bg-zinc-800",
        disabled && "opacity-50 cursor-not-allowed"
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform  left-0.5",
          on ? "translate-x-[16px]" : "translate-x-0"
        )}
      />
    </button>
  );
}

export function SopConfigurator({
  categories,
  stages,
  templates,
  gateConfig,
}: SopConfiguratorProps) {
  const [isPending, startTransition] = useTransition();

  // Selected category in sidebar (defaults to the first one)
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(categories[0]?.id ?? "");

  // Tab filter for categories in sidebar: active or inactive
  const [categoryFilterTab, setCategoryFilterTab] = useState<"active" | "inactive">("active");

  // Accordion collapsed state for stages
  const [collapsedStages, setCollapsedStages] = useState<Record<string, boolean>>({});

  // Modal open states
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [isStageModalOpen, setIsStageModalOpen] = useState(false);
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);

  // Active target IDs for editing
  const [editCategoryId, setEditCategoryId] = useState<string | null>(null);
  const [editStageId, setEditStageId] = useState<string | null>(null);
  const [editTemplateId, setEditTemplateId] = useState<string | null>(null);
  
  // Track stage ID when adding new template/step
  const [targetStageIdForNewTemplate, setTargetStageIdForNewTemplate] = useState<string>("");

  // Form states
  const [editCategoryForm, setEditCategoryForm] = useState({ name: "", code: "", order: 0, active: true });
  const [editStageForm, setEditStageForm] = useState({ name: "", order: 1, active: true, enforcePrevGate: true });
  const [editTemplateForm, setEditTemplateForm] = useState({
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

  // Local template edits state for batch save
  const [templateEdits, setTemplateEdits] = useState<Record<string, { isRequiredDefault: boolean; active: boolean }>>({});

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleCategoryChange = (catId: string) => {
    setSelectedCategoryId(catId);
    setTemplateEdits({});
  };

  // Computed data
  const activeCategory = categories.find((c) => c.id === selectedCategoryId);
  const filteredStages = stages.filter((s) => s.categoryId === selectedCategoryId);

  const displayedCategories = categories.filter((c) => {
    return categoryFilterTab === "active" ? c.active : !c.active;
  });

  // Check if category gate is enabled (fallback to global gate if not set)
  const isCategoryGateEnabled = activeCategory 
    ? (activeCategory.id in gateConfig.perCategory ? gateConfig.perCategory[activeCategory.id] : gateConfig.enabled)
    : false;

  const handleAction = (actionFn: () => Promise<{ success: boolean; error?: string }>) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    startTransition(async () => {
      const res = await actionFn();
      if (res.success) {
        setSuccessMsg("Lưu cấu hình thành công!");
        closeAllModals();
      } else {
        setErrorMsg(res.error ?? "Đã xảy ra lỗi hệ thống");
      }
    });
  };

  const closeAllModals = () => {
    setIsCategoryModalOpen(false);
    setIsStageModalOpen(false);
    setIsTemplateModalOpen(false);
    setEditCategoryId(null);
    setEditStageId(null);
    setEditTemplateId(null);
    setTargetStageIdForNewTemplate("");
  };

  // --- Category Actions ---
  const openAddCategoryModal = () => {
    setEditCategoryId(null);
    setEditCategoryForm({ name: "", code: "", order: categories.length, active: true });
    setIsCategoryModalOpen(true);
  };

  const openEditCategoryModal = (cat: TaskCategory) => {
    setEditCategoryId(cat.id);
    setEditCategoryForm({ name: cat.name, code: cat.code, order: cat.order, active: cat.active });
    setIsCategoryModalOpen(true);
  };

  const handleSaveCategory = () => {
    if (!editCategoryForm.name.trim() || !editCategoryForm.code.trim()) {
      setErrorMsg("Vui lòng điền đầy đủ Tên và Mã danh mục");
      return;
    }
    handleAction(() => saveTaskCategoryAction(editCategoryId, editCategoryForm));
  };

  // --- Stage Actions ---
  const openAddStageModal = () => {
    setEditStageId(null);
    setEditStageForm({ name: "", order: filteredStages.length + 1, active: true, enforcePrevGate: true });
    setIsStageModalOpen(true);
  };

  const openEditStageModal = (stg: TaskStage) => {
    setEditStageId(stg.id);
    setEditStageForm({ name: stg.name, order: stg.order, active: stg.active, enforcePrevGate: stg.enforcePrevGate ?? true });
    setIsStageModalOpen(true);
  };

  const handleToggleStageEnforceGate = (stage: TaskStage) => {
    handleAction(async () => {
      return await toggleStageEnforceGateAction(stage.id, !stage.enforcePrevGate);
    });
  };

  const handleSaveStage = () => {
    if (!editStageForm.name.trim()) {
      setErrorMsg("Vui lòng điền Tên giai đoạn");
      return;
    }
    handleAction(() => saveTaskStageAction(editStageId, { ...editStageForm, categoryId: selectedCategoryId }));
  };

  // --- Template Actions ---
  const openAddTemplateModal = (stageId: string) => {
    setEditTemplateId(null);
    setTargetStageIdForNewTemplate(stageId);
    
    // Auto-calculate sortOrder for the new step in this stage
    const currentSteps = templates.filter((t) => t.stageId === stageId);
    setEditTemplateForm({
      code: "",
      name: "",
      groupCode: "AC",
      isRequiredDefault: true,
      isGate: false,
      requiresReview: false,
      benchmarkHours: 1.0,
      appliesWhen: "always",
      sortOrder: currentSteps.length,
      active: true,
    });
    setIsTemplateModalOpen(true);
  };

  const openEditTemplateModal = (tmpl: TaskTemplate) => {
    setEditTemplateId(tmpl.id);
    setTargetStageIdForNewTemplate(tmpl.stageId);
    setEditTemplateForm({
      code: tmpl.code,
      name: tmpl.name,
      groupCode: tmpl.groupCode,
      isRequiredDefault: tmpl.isRequiredDefault,
      isGate: tmpl.isGate,
      requiresReview: tmpl.requiresReview,
      benchmarkHours: tmpl.benchmarkHours,
      appliesWhen: tmpl.appliesWhen,
      sortOrder: tmpl.sortOrder,
      active: tmpl.active,
    });
    setIsTemplateModalOpen(true);
  };

  const handleSaveTemplate = () => {
    if (!editTemplateForm.name.trim() || !editTemplateForm.code.trim()) {
      setErrorMsg("Vui lòng điền đầy đủ Tên và Mã bước việc chuẩn");
      return;
    }
    handleAction(() => saveTaskTemplateAction(editTemplateId, {
      ...editTemplateForm,
      stageId: targetStageIdForNewTemplate,
      categoryId: selectedCategoryId,
    }));
  };

  // Inline Toggles for template properties (active, isRequiredDefault) - LOCAL ONLY
  const handleToggleTemplateRequired = (tmpl: TaskTemplate) => {
    if (tmpl.isGate) return; // Gates must always be required
    const current = templateEdits[tmpl.id] || { isRequiredDefault: tmpl.isRequiredDefault, active: tmpl.active };
    setTemplateEdits((prev) => ({
      ...prev,
      [tmpl.id]: {
        ...current,
        isRequiredDefault: !current.isRequiredDefault,
      },
    }));
  };

  const handleToggleCategoryActive = (cat: TaskCategory) => {
    handleAction(() => saveTaskCategoryAction(cat.id, {
      name: cat.name,
      code: cat.code,
      order: cat.order,
      active: !cat.active
    }));
  };

  const handleToggleStageActive = (stg: TaskStage) => {
    handleAction(() => saveTaskStageAction(stg.id, {
      name: stg.name,
      order: stg.order,
      active: !stg.active,
      categoryId: selectedCategoryId
    }));
  };

  const handleToggleTemplateActive = (tmpl: TaskTemplate) => {
    if (tmpl.isGate) return; // Gates must always be active
    const current = templateEdits[tmpl.id] || { isRequiredDefault: tmpl.isRequiredDefault, active: tmpl.active };
    setTemplateEdits((prev) => ({
      ...prev,
      [tmpl.id]: {
        ...current,
        active: !current.active,
      },
    }));
  };

  // Batch save all modified templates
  const handleSaveChanges = async () => {
    const promises = Object.entries(templateEdits).map(([id, edit]) => {
      const original = templates.find((t) => t.id === id);
      if (!original) return Promise.resolve({ success: true });
      if (original.isRequiredDefault === edit.isRequiredDefault && original.active === edit.active) {
        return Promise.resolve({ success: true });
      }
      return saveTaskTemplateAction(id, {
        code: original.code,
        name: original.name,
        groupCode: original.groupCode,
        stageId: original.stageId,
        categoryId: original.categoryId,
        isRequiredDefault: edit.isRequiredDefault,
        isGate: original.isGate,
        requiresReview: original.requiresReview,
        benchmarkHours: original.benchmarkHours,
        appliesWhen: original.appliesWhen,
        sortOrder: original.sortOrder,
        active: edit.active,
      });
    });

    handleAction(async () => {
      const results = await Promise.all(promises);
      const failed = results.find((r) => !r.success) as { success: boolean; error?: string } | undefined;
      if (failed) {
        return { success: false, error: failed.error ?? "Đã xảy ra lỗi khi lưu một số đầu việc" };
      }
      setTemplateEdits({});
      return { success: true };
    });
  };

  // --- Gate Configuration Toggles ---
  const handleToggleGlobalGate = () => {
    handleAction(() => setGateEnabledAction(!gateConfig.enabled));
  };

  const handleToggleCategoryGate = (catId: string, currentVal: boolean) => {
    handleAction(() => setCategoryGateEnabledAction(catId, !currentVal));
  };

  const toggleStageCollapse = (stageId: string) => {
    setCollapsedStages((prev) => ({
      ...prev,
      [stageId]: !prev[stageId],
    }));
  };

  return (
    <div data-settings-full-width className="min-w-0 space-y-6">
      {/* Header section with Global Gate toggle */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between border-b border-zinc-100 dark:border-zinc-900 pb-5">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 md:text-2xl flex items-center gap-2">
            <Settings className="h-6 w-6 text-brand-500" />
            <span>Cấu hình Quy trình Chuẩn</span>
          </h1>
        </div>

        {/* Global Gate configuration switch */}
        <div className="flex items-center gap-3 bg-zinc-50 dark:bg-zinc-900 px-4 py-2.5 rounded-lg border border-zinc-200/50 dark:border-zinc-800/50">
          <div className="text-right">
            <span className="block text-xs font-bold text-zinc-800 dark:text-zinc-200">Cửa Khóa Toàn Hệ Thống</span>
            <span className="block text-[10px] text-zinc-400">Yêu cầu duyệt qua các Gate</span>
          </div>
          <Toggle 
            on={gateConfig.enabled} 
            disabled={isPending} 
            onClick={handleToggleGlobalGate} 
          />
        </div>
      </div>

      {/* Action status messages */}
      {errorMsg && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/20 border border-red-200/50 p-4 text-xs font-medium text-red-700 dark:text-red-400 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="rounded-lg bg-green-50 dark:bg-green-950/20 border border-green-200/50 p-4 text-xs font-medium text-green-700 dark:text-green-400 flex items-center gap-2">
          <CheckCircle className="h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Main unified layout: Sidebar & Detail columns */}
      <div className="grid gap-6 lg:grid-cols-12 items-start">
        
        {/* Left Column: Category Sidebar */}
        <div className="lg:col-span-4 bg-white dark:bg-zinc-950 rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-hidden ">
          <div className="p-4 border-b border-zinc-100 dark:border-zinc-900 bg-zinc-50/50 dark:bg-zinc-900/10 flex items-center justify-between">
            <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5 uppercase tracking-wider">
              <Layers className="h-4 w-4 text-brand-500" />
              Danh mục SOP ({categories.length})
            </span>
          </div>

          {/* Sub-tabs: Hoạt động vs Ngưng dùng */}
          <div className="p-2 border-b border-zinc-100 dark:border-zinc-900 bg-zinc-50/20 dark:bg-zinc-900/5 flex gap-1.5 text-xs">
            <button
              onClick={() => setCategoryFilterTab("active")}
              className={cn(
                "flex-1 py-1.5 rounded-lg font-bold text-center transition-all cursor-pointer",
                categoryFilterTab === "active"
                  ? "bg-white dark:bg-zinc-900 text-brand-600 dark:text-brand-400  border border-zinc-200/50 dark:border-zinc-800"
                  : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
              )}
            >
              Hoạt động ({categories.filter(c => c.active).length})
            </button>
            <button
              onClick={() => setCategoryFilterTab("inactive")}
              className={cn(
                "flex-1 py-1.5 rounded-lg font-bold text-center transition-all cursor-pointer",
                categoryFilterTab === "inactive"
                  ? "bg-white dark:bg-zinc-900 text-amber-600 dark:text-amber-400  border border-zinc-200/50 dark:border-zinc-800"
                  : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
              )}
            >
              Ngưng dùng ({categories.filter(c => !c.active).length})
            </button>
          </div>
          
          <div className="p-2 space-y-1 max-h-[500px] overflow-y-auto">
            {displayedCategories.length === 0 ? (
              <div className="py-8 text-center text-zinc-400 dark:text-zinc-500 text-xs italic">
                {categoryFilterTab === "active" ? "Không có danh mục nào đang hoạt động." : "Không có danh mục nào ngưng sử dụng."}
              </div>
            ) : (
              displayedCategories.map((cat) => {
                const isSelected = cat.id === selectedCategoryId;
                return (
                  <div
                    key={cat.id}
                    onClick={() => handleCategoryChange(cat.id)}
                    className={cn(
                      "group flex items-center justify-between px-3 py-2.5 rounded-lg cursor-pointer transition-all border",
                      isSelected 
                        ? "bg-brand-50/70 border-brand-500/20 text-brand-700 dark:bg-brand-950/20 dark:border-brand-500/30 dark:text-brand-400" 
                        : "border-transparent hover:bg-zinc-50 dark:hover:bg-zinc-900/50 text-zinc-700 dark:text-zinc-300"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={cn(
                        "text-[10px] font-bold font-mono px-2 py-0.5 rounded-lg shrink-0 transition-colors",
                        isSelected
                          ? "bg-brand-100/80 text-brand-800 dark:bg-brand-900/50 dark:text-brand-300"
                          : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"
                      )}>
                        {cat.code}
                      </span>
                      <span className="text-xs font-semibold truncate">{cat.name}</span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                      {/* Active Status Button */}
                      <button
                        onClick={() => handleToggleCategoryActive(cat)}
                        disabled={isPending}
                        className={cn(
                          "px-2 py-0.5 rounded-lg text-[9px] font-bold transition-all border cursor-pointer shrink-0 select-none",
                          cat.active
                            ? "bg-green-50 text-green-700 hover:bg-green-100 border-green-200/30 dark:bg-green-950/20 dark:text-green-400 dark:hover:bg-green-950/30"
                            : "bg-zinc-100 text-zinc-500 hover:bg-zinc-200 border-zinc-200 dark:bg-zinc-850 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:border-zinc-800"
                        )}
                        title={cat.active ? "Click để ngưng sử dụng" : "Click để kích hoạt"}
                      >
                        {cat.active ? "Đang dùng" : "Ngưng dùng"}
                      </button>
                      
                      {/* Edit button */}
                      <button
                        type="button"
                        onClick={() => openEditCategoryModal(cat)}
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 text-zinc-400 hover:text-brand-500 rounded-lg hover:bg-white dark:hover:bg-zinc-900 transition-all"
                      >
                        <Edit className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="p-3 border-t border-zinc-100 dark:border-zinc-900 bg-zinc-50/20 dark:bg-zinc-900/5">
            <button
              onClick={openAddCategoryModal}
              className="w-full border border-dashed border-zinc-200 dark:border-zinc-800 hover:border-brand-500 dark:hover:border-brand-400 text-zinc-500 hover:text-brand-500 dark:hover:text-brand-400 py-2.5 rounded-lg text-center flex items-center justify-center gap-1.5 font-semibold text-xs transition-all cursor-pointer bg-white dark:bg-zinc-950"
            >
              <Plus className="h-4 w-4" />
              <span>Thêm Danh mục Mới</span>
            </button>
          </div>
        </div>

        {/* Right Column: Stages & Templates details */}
        <div className="lg:col-span-8 space-y-5">
          {activeCategory ? (
            <>
              {/* Category info and Specific Gate toggle */}
              <div className="bg-white dark:bg-zinc-950 rounded-lg border border-zinc-200 dark:border-zinc-800 p-5  flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold font-mono px-2 py-0.5 rounded-lg bg-brand-50 dark:bg-brand-950/50 text-brand-700 dark:text-brand-400 border border-brand-200/20">
                      Danh mục: {activeCategory.code}
                    </span>
                    <span className={cn(
                      "text-[9px] font-bold px-2 py-0.5 rounded-md",
                      activeCategory.active ? "bg-green-50 text-green-700 dark:bg-green-950/20 dark:text-green-400" : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800"
                    )}>
                      {activeCategory.active ? "Đang sử dụng" : "Ngưng dùng"}
                    </span>
                  </div>
                  <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-50 mt-1.5">{activeCategory.name}</h2>
                </div>

                <div className="flex items-center gap-3 bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-100 dark:border-zinc-900 p-3 rounded-lg">
                  <div>
                    <span className="block text-xs font-bold text-zinc-800 dark:text-zinc-200">Cửa Khóa Danh Mục</span>
                    <span className="block text-[10px] text-zinc-400">Áp dụng Gate cho riêng {activeCategory.code}</span>
                  </div>
                  <Toggle 
                    on={isCategoryGateEnabled} 
                    disabled={isPending} 
                    onClick={() => handleToggleCategoryGate(activeCategory.id, isCategoryGateEnabled)} 
                  />
                </div>
              </div>

              {/* Unsaved changes banner */}
              {Object.keys(templateEdits).length > 0 && (
                <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-200/50 p-4 rounded-lg flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between text-xs font-semibold text-amber-800 dark:text-amber-400 animate-in fade-in slide-in-from-top-2 duration-200 ">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="h-4.5 w-4.5 text-amber-600 dark:text-amber-500 shrink-0" />
                    <span>Bạn có thay đổi chưa lưu trên cấu hình các đầu việc của danh mục này.</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                    <button
                      onClick={() => setTemplateEdits({})}
                      className="px-3.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-white dark:hover:bg-zinc-900 font-bold transition-all text-zinc-700 dark:text-zinc-350 cursor-pointer"
                    >
                      Hủy bỏ
                    </button>
                    <button
                      onClick={handleSaveChanges}
                      disabled={isPending}
                      className="px-3.5 py-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-bold transition-all shadow cursor-pointer"
                    >
                      {isPending ? "Đang lưu..." : "Lưu thay đổi"}
                    </button>
                  </div>
                </div>
              )}

              {/* Stages List */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-zinc-500 uppercase tracking-wider flex items-center gap-1.5">
                    <FolderOpen className="h-4 w-4 text-zinc-400" />
                    Các Giai đoạn thuộc Quy trình ({filteredStages.length})
                  </h3>
                </div>

                <div className="space-y-3">
                  {filteredStages.map((stage) => {
                    const isCollapsed = !!collapsedStages[stage.id];
                    const stageTemplates = templates.filter((t) => t.stageId === stage.id);
                    return (
                      <div 
                        key={stage.id}
                        className="bg-white dark:bg-zinc-950 rounded-lg border border-zinc-200 dark:border-zinc-800  overflow-hidden"
                      >
                        {/* Stage Accordion Header */}
                        <div 
                          className={cn(
                            "p-4 flex items-center justify-between gap-4 select-none cursor-pointer transition-colors",
                            isCollapsed ? "bg-zinc-50/10 hover:bg-zinc-50/40 dark:hover:bg-zinc-900/10" : "bg-zinc-50/30 dark:bg-zinc-900/20 border-b border-zinc-100 dark:border-zinc-900"
                          )}
                          onClick={() => toggleStageCollapse(stage.id)}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <button
                              type="button"
                              className="text-zinc-400 hover:text-zinc-600 transition-transform"
                            >
                              {isCollapsed ? (
                                <ChevronRight className="h-4 w-4" />
                              ) : (
                                <ChevronDown className="h-4 w-4" />
                              )}
                            </button>
                            <span className="font-mono text-xs font-bold bg-zinc-100 dark:bg-zinc-850 px-2 py-0.5 rounded-lg text-zinc-500 shrink-0">
                              Giai đoạn {stage.order}
                            </span>
                            <span className={cn(
                              "font-bold text-sm truncate",
                              stage.active ? "text-zinc-800 dark:text-zinc-200" : "text-zinc-400 dark:text-zinc-600 line-through decoration-zinc-300 dark:decoration-zinc-850"
                            )}>
                              {stage.name}
                            </span>
                            {!stage.active && (
                              <span className="bg-zinc-100 text-zinc-500 dark:bg-zinc-850 px-1.5 py-0.5 rounded text-[8px] font-bold">
                                Ngưng dùng
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                            {/* Toggle Enforce Prev Gate for stage 2 and above */}
                            {stage.order >= 2 && (
                              <div
                                className="flex items-center gap-1.5 px-2 py-0.5 rounded-lg border bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800"
                                title={
                                  stage.enforcePrevGate
                                    ? "BẬT: Bắt buộc Cửa khóa (Gate) của giai đoạn trước hoàn thành mới mở giai đoạn này"
                                    : "TẮT: Mở giai đoạn này cho làm tự do ngay từ đầu, không phụ thuộc Gate giai đoạn trước"
                                }
                              >
                                <span className="text-[10px] font-medium text-zinc-600 dark:text-zinc-350 flex items-center gap-1">
                                  {stage.enforcePrevGate ? (
                                    <Lock className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                                  ) : (
                                    <Unlock className="h-3 w-3 text-zinc-400" />
                                  )}
                                  Khóa Gate GĐ trước
                                </span>
                                <Toggle
                                  on={stage.enforcePrevGate}
                                  disabled={isPending}
                                  onClick={() => handleToggleStageEnforceGate(stage)}
                                />
                              </div>
                            )}

                            {/* Active Status Button */}
                            <button
                              onClick={() => handleToggleStageActive(stage)}
                              disabled={isPending}
                              className={cn(
                                "px-2 py-0.5 rounded-lg text-[9px] font-bold transition-all border cursor-pointer select-none",
                                stage.active
                                  ? "bg-green-50 text-green-700 hover:bg-green-100 border-green-200/30 dark:bg-green-950/20 dark:text-green-400 dark:hover:bg-green-950/30"
                                  : "bg-zinc-100 text-zinc-500 hover:bg-zinc-200 border-zinc-200 dark:bg-zinc-850 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:border-zinc-800"
                              )}
                              title={stage.active ? "Click để ngưng sử dụng giai đoạn" : "Click để kích hoạt giai đoạn"}
                            >
                              {stage.active ? "Đang dùng" : "Ngưng dùng"}
                            </button>

                            {/* Edit Stage */}
                            <button
                              type="button"
                              onClick={() => openEditStageModal(stage)}
                              className="p-1.5 text-zinc-400 hover:text-brand-500 rounded-lg hover:bg-white dark:hover:bg-zinc-900 transition-all border border-transparent hover:border-zinc-100 dark:hover:border-zinc-800"
                              title="Sửa giai đoạn"
                            >
                              <Edit className="h-3.5 w-3.5" />
                            </button>

                            {/* Add Template step directly within this stage */}
                            <button
                              type="button"
                              onClick={() => openAddTemplateModal(stage.id)}
                              className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-brand-50 text-brand-600 hover:bg-brand-100 dark:bg-brand-950/30 dark:text-brand-400 dark:hover:bg-brand-950/50 flex items-center gap-1 transition-all border border-brand-200/10"
                            >
                              <Plus className="h-3 w-3" />
                              <span>Thêm đầu việc</span>
                            </button>
                          </div>
                        </div>

                        {/* Stage Accordion Content */}
                        {!isCollapsed && (
                          <div className="p-4 overflow-x-auto">
                            {stageTemplates.length > 0 ? (
                              <table className="w-full text-left border-collapse min-w-[600px] text-xs">
                                <thead>
                                  <tr className="border-b border-zinc-100 dark:border-zinc-900 text-zinc-400 font-semibold uppercase tracking-wider text-[9px] pb-2">
                                    <th className="pb-3 pr-2">Mã bước</th>
                                    <th className="pb-3">Tên bước việc</th>
                                    <th className="pb-3 text-center">Nhóm BP</th>
                                    <th className="pb-3 text-center">Giờ định mức</th>
                                    <th className="pb-3 text-center" title="Bắt buộc mặc định cho tất cả doanh nghiệp mới">Mặc định</th>
                                    <th className="pb-3 text-center" title="Bật/Tắt đầu việc này trong quy trình">Sử dụng</th>
                                    <th className="pb-3 text-right">Hành động</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-zinc-50 dark:divide-zinc-900/50">
                                  {stageTemplates.map((tmpl) => {
                                    const edit = templateEdits[tmpl.id];
                                    const isRequired = edit !== undefined ? edit.isRequiredDefault : tmpl.isRequiredDefault;
                                    const isActive = edit !== undefined ? edit.active : tmpl.active;
                                    return (
                                      <tr key={tmpl.id} className="hover:bg-zinc-50/20 dark:hover:bg-zinc-900/5">
                                        <td className="py-3 font-bold font-mono text-zinc-500 dark:text-zinc-450 pr-2">
                                          {tmpl.code}
                                        </td>
                                        
                                        <td className="py-3 font-medium text-zinc-800 dark:text-zinc-200">
                                          <div className="flex items-center gap-1.5 flex-wrap">
                                            <span>{tmpl.name}</span>
                                            {tmpl.isGate && (
                                              <span className="bg-red-50 text-red-700 dark:bg-red-950/20 dark:text-red-450 px-1.5 py-0.5 rounded text-[8px] font-bold border border-red-200/30 flex items-center gap-0.5">
                                                <Lock className="h-2 w-2" />
                                                Gate
                                              </span>
                                            )}
                                          </div>
                                        </td>

                                        <td className="py-3 text-center font-bold text-zinc-500">
                                          {tmpl.groupCode}
                                        </td>

                                        <td className="py-3 text-center text-zinc-500">
                                          {tmpl.benchmarkHours}h
                                        </td>

                                        <td className="py-3 text-center">
                                          <Toggle
                                            on={isRequired}
                                            disabled={isPending || tmpl.isGate}
                                            onClick={() => handleToggleTemplateRequired(tmpl)}
                                            title={tmpl.isGate ? "Mốc chặn Gate luôn là bắt buộc" : "Bật/Tắt bắt buộc"}
                                          />
                                        </td>

                                        <td className="py-3 text-center">
                                          {tmpl.isGate ? (
                                            <span 
                                              className="px-2 py-0.5 rounded-lg text-[9px] font-bold border bg-red-50 text-red-700 border-red-200/30 dark:bg-red-950/20 dark:text-red-450 inline-block select-none opacity-80 cursor-not-allowed"
                                              title="Mốc chặn Gate luôn ở trạng thái đang sử dụng"
                                            >
                                              Đang dùng
                                            </span>
                                          ) : (
                                            <button
                                              onClick={() => handleToggleTemplateActive(tmpl)}
                                              disabled={isPending}
                                              className={cn(
                                                "px-2 py-0.5 rounded-lg text-[9px] font-bold transition-all border cursor-pointer inline-block select-none",
                                                isActive
                                                  ? "bg-green-50 text-green-700 hover:bg-green-100 border-green-200/30 dark:bg-green-950/20 dark:text-green-400 dark:hover:bg-green-950/30"
                                                  : "bg-zinc-100 text-zinc-500 hover:bg-zinc-200 border-zinc-200 dark:bg-zinc-850 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:border-zinc-800"
                                              )}
                                              title="Click để Bật/Tắt sử dụng"
                                            >
                                              {isActive ? "Đang dùng" : "Ngưng dùng"}
                                            </button>
                                          )}
                                        </td>

                                        <td className="py-3 text-right">
                                          <button
                                            type="button"
                                            onClick={() => openEditTemplateModal(tmpl)}
                                            className="p-1.5 text-zinc-400 hover:text-brand-500 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-900 transition-all border border-transparent hover:border-zinc-200/50 dark:hover:border-zinc-800"
                                          >
                                            <Edit className="h-3.5 w-3.5" />
                                          </button>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            ) : (
                              <div className="py-8 text-center text-zinc-400 italic">
                                Chưa có đầu việc chuẩn nào được định nghĩa trong giai đoạn này.
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {filteredStages.length === 0 && (
                    <div className="bg-white dark:bg-zinc-950 rounded-lg border border-zinc-200 dark:border-zinc-800 p-8 text-center text-zinc-400 italic">
                      Chưa có giai đoạn nào được thiết lập. Hãy bấm nút phía dưới để thêm giai đoạn đầu tiên.
                    </div>
                  )}
                </div>

                {/* Add Stage button */}
                <button
                  onClick={openAddStageModal}
                  className="w-full border border-dashed border-zinc-200 dark:border-zinc-800 hover:border-brand-500 dark:hover:border-brand-400 text-zinc-500 hover:text-brand-500 dark:hover:text-brand-400 py-3.5 rounded-lg text-center flex items-center justify-center gap-1.5 font-bold text-xs transition-all cursor-pointer bg-white dark:bg-zinc-950"
                >
                  <Plus className="h-4 w-4" />
                  <span>Thêm Giai đoạn Mới</span>
                </button>
              </div>
            </>
          ) : (
            <div className="bg-white dark:bg-zinc-950 rounded-lg border border-zinc-200 dark:border-zinc-800 p-12 text-center text-zinc-400 italic flex flex-col items-center gap-3">
              <AlertCircle className="h-10 w-10 text-zinc-300 dark:text-zinc-700" />
              <span>Chưa có danh mục nào. Hãy thêm danh mục dịch vụ đầu tiên ở cột bên trái.</span>
            </div>
          )}
        </div>
      </div>

      {/* ============================================================
          MODALS & FORM POPUPS (Using overlay glassmorphism UI)
          ============================================================ */}

      {/* 1. Category Modal (Add / Edit) */}
      {isCategoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm transition-opacity">
          <div className="w-full max-w-md rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 shadow-xl space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="border-b border-zinc-100 dark:border-zinc-900 pb-3">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
                {editCategoryId ? "Cập nhật Danh mục" : "Thêm Danh mục Mới"}
              </h3>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-zinc-500 dark:text-zinc-450 mb-1.5">Tên Danh mục</label>
                <input
                  type="text"
                  value={editCategoryForm.name}
                  onChange={(e) => setEditCategoryForm({ ...editCategoryForm, name: e.target.value })}
                  placeholder="Ví dụ: Kế toán thuế"
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>

              <div>
                <label className="block font-bold text-zinc-500 dark:text-zinc-450 mb-1.5">Mã Danh mục (Viết liền hoa)</label>
                <input
                  type="text"
                  value={editCategoryForm.code}
                  onChange={(e) => setEditCategoryForm({ ...editCategoryForm, code: e.target.value.toUpperCase() })}
                  placeholder="Ví dụ: ACC"
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>

              <div>
                <label className="block font-bold text-zinc-500 dark:text-zinc-450 mb-1.5">Thứ tự ưu tiên sắp xếp</label>
                <input
                  type="number"
                  value={editCategoryForm.order}
                  onChange={(e) => setEditCategoryForm({ ...editCategoryForm, order: Number(e.target.value) })}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <input
                  type="checkbox"
                  id="modal-cat-active"
                  checked={editCategoryForm.active}
                  onChange={(e) => setEditCategoryForm({ ...editCategoryForm, active: e.target.checked })}
                  className="rounded border-zinc-300 dark:border-zinc-700 text-brand-600 focus:ring-brand-500 h-4 w-4 cursor-pointer"
                />
                <label htmlFor="modal-cat-active" className="font-bold text-zinc-700 dark:text-zinc-350 cursor-pointer">Kích hoạt danh mục này</label>
              </div>

              <div className="flex items-center gap-3 pt-3 border-t border-zinc-100 dark:border-zinc-900">
                <button
                  type="button"
                  onClick={closeAllModals}
                  className="flex-1 rounded-lg border border-zinc-200 dark:border-zinc-800 py-2.5 font-semibold text-center hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-650 dark:text-zinc-350 cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  onClick={handleSaveCategory}
                  disabled={isPending}
                  className="flex-1 rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-semibold py-2.5 shadow cursor-pointer transition-colors"
                >
                  Lưu lại
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. Stage Modal (Add / Edit) */}
      {isStageModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm transition-opacity">
          <div className="w-full max-w-md rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 shadow-xl space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="border-b border-zinc-100 dark:border-zinc-900 pb-3">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
                {editStageId ? "Cập nhật Giai đoạn" : "Thêm Giai đoạn Mới"}
              </h3>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-zinc-500 dark:text-zinc-450 mb-1.5">Tên Giai đoạn</label>
                <input
                  type="text"
                  value={editStageForm.name}
                  onChange={(e) => setEditStageForm({ ...editStageForm, name: e.target.value })}
                  placeholder="Ví dụ: Thu thập thông tin chứng từ"
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>

              <div>
                <label className="block font-bold text-zinc-500 dark:text-zinc-450 mb-1.5">Thứ tự giai đoạn (Số nguyên 0, 1, 2...)</label>
                <input
                  type="number"
                  value={editStageForm.order}
                  onChange={(e) => setEditStageForm({ ...editStageForm, order: Number(e.target.value) })}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <input
                  type="checkbox"
                  id="modal-stg-active"
                  checked={editStageForm.active}
                  onChange={(e) => setEditStageForm({ ...editStageForm, active: e.target.checked })}
                  className="rounded border-zinc-300 dark:border-zinc-700 text-brand-600 focus:ring-brand-500 h-4 w-4 cursor-pointer"
                />
                <label htmlFor="modal-stg-active" className="font-bold text-zinc-700 dark:text-zinc-350 cursor-pointer">Kích hoạt giai đoạn này</label>
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <input
                  type="checkbox"
                  id="modal-stg-gate"
                  checked={editStageForm.enforcePrevGate}
                  onChange={(e) => setEditStageForm({ ...editStageForm, enforcePrevGate: e.target.checked })}
                  className="rounded border-zinc-300 dark:border-zinc-700 text-brand-600 focus:ring-brand-500 h-4 w-4 cursor-pointer"
                />
                <label htmlFor="modal-stg-gate" className="font-bold text-zinc-700 dark:text-zinc-350 cursor-pointer">
                  Bắt buộc hoàn thành Cửa khóa (Gate) của GĐ trước
                </label>
              </div>

              <div className="flex items-center gap-3 pt-3 border-t border-zinc-100 dark:border-zinc-900">
                <button
                  type="button"
                  onClick={closeAllModals}
                  className="flex-1 rounded-lg border border-zinc-200 dark:border-zinc-800 py-2.5 font-semibold text-center hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-650 dark:text-zinc-350 cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  onClick={handleSaveStage}
                  disabled={isPending}
                  className="flex-1 rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-semibold py-2.5 shadow cursor-pointer transition-colors"
                >
                  Lưu lại
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. Template/Step Modal (Add / Edit) */}
      {isTemplateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm transition-opacity">
          <div className="w-full max-w-lg rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 shadow-xl space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="border-b border-zinc-100 dark:border-zinc-900 pb-3">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
                {editTemplateId ? "Cập nhật Đầu việc chuẩn" : "Thêm Đầu việc chuẩn Mới"}
              </h3>
            </div>

            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-zinc-500 dark:text-zinc-450 mb-1.5">Mã Bước (VD: AC-1, KS-2)</label>
                  <input
                    type="text"
                    value={editTemplateForm.code}
                    onChange={(e) => setEditTemplateForm({ ...editTemplateForm, code: e.target.value.toUpperCase() })}
                    placeholder="ACC-1"
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-zinc-500 dark:text-zinc-450 mb-1.5">Mẫu việc sắp xếp (Thứ tự)</label>
                  <input
                    type="number"
                    value={editTemplateForm.sortOrder}
                    onChange={(e) => setEditTemplateForm({ ...editTemplateForm, sortOrder: Number(e.target.value) })}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-zinc-500 dark:text-zinc-450 mb-1.5">Tên Đầu việc chuẩn</label>
                <input
                  type="text"
                  value={editTemplateForm.name}
                  onChange={(e) => setEditTemplateForm({ ...editTemplateForm, name: e.target.value })}
                  placeholder="Ví dụ: Nhập hóa đơn đầu vào lên phần mềm"
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-zinc-500 dark:text-zinc-450 mb-1.5">Nhóm BP Phụ trách</label>
                  <select
                    value={editTemplateForm.groupCode}
                    onChange={(e) => setEditTemplateForm({ ...editTemplateForm, groupCode: e.target.value })}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-500"
                  >
                    <option value="AC">AC (Chuyên viên chính)</option>
                    <option value="KS">KS (Reviewer / Kiểm soát)</option>
                    <option value="TA">TA (Trợ lý)</option>
                    <option value="RS">RS (QC / QC Manager)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-zinc-500 dark:text-zinc-450 mb-1.5">Số Giờ Định Mức</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editTemplateForm.benchmarkHours}
                    onChange={(e) => setEditTemplateForm({ ...editTemplateForm, benchmarkHours: Number(e.target.value) })}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-zinc-500 dark:text-zinc-450 mb-1.5">Điều kiện tự động sinh việc</label>
                <select
                  value={editTemplateForm.appliesWhen}
                  onChange={(e) => setEditTemplateForm({ ...editTemplateForm, appliesWhen: e.target.value })}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-brand-500"
                >
                  <option value="always">Luôn luôn sinh (always)</option>
                  <option value="monthly">Chỉ sinh cho kỳ THÁNG (monthly)</option>
                  <option value="quarterly">Chỉ sinh cho kỳ QUÝ (quarterly)</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4 bg-zinc-50 dark:bg-zinc-900/50 p-3 rounded-lg border border-zinc-100 dark:border-zinc-900">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="modal-tmpl-is-gate"
                    checked={editTemplateForm.isGate}
                    onChange={(e) => {
                      const val = e.target.checked;
                      // Gate MUST be required and active
                      setEditTemplateForm({
                        ...editTemplateForm,
                        isGate: val,
                        isRequiredDefault: val ? true : editTemplateForm.isRequiredDefault,
                        active: val ? true : editTemplateForm.active,
                      });
                    }}
                    className="rounded border-zinc-300 dark:border-zinc-700 text-brand-600 focus:ring-brand-500 h-4 w-4 cursor-pointer"
                  />
                  <label htmlFor="modal-tmpl-is-gate" className="font-bold text-zinc-700 dark:text-zinc-350 cursor-pointer">
                    Cửa khóa (Gate)
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="modal-tmpl-req"
                    checked={editTemplateForm.isGate ? true : editTemplateForm.isRequiredDefault}
                    disabled={editTemplateForm.isGate}
                    onChange={(e) => setEditTemplateForm({ ...editTemplateForm, isRequiredDefault: e.target.checked })}
                    className="rounded border-zinc-300 dark:border-zinc-700 text-brand-600 focus:ring-brand-500 h-4 w-4 cursor-pointer disabled:opacity-50"
                  />
                  <label 
                    htmlFor="modal-tmpl-req" 
                    className={cn(
                      "font-bold cursor-pointer",
                      editTemplateForm.isGate ? "text-zinc-400 dark:text-zinc-650" : "text-zinc-700 dark:text-zinc-350"
                    )}
                  >
                    Bắt buộc mặc định
                  </label>
                </div>

                <div className="col-span-2 flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="modal-tmpl-review"
                    checked={editTemplateForm.requiresReview}
                    onChange={(e) => setEditTemplateForm({ ...editTemplateForm, requiresReview: e.target.checked })}
                    className="rounded border-zinc-300 dark:border-zinc-700 text-purple-600 focus:ring-purple-500 h-4 w-4 cursor-pointer"
                  />
                  <label htmlFor="modal-tmpl-review" className="font-bold text-purple-700 dark:text-purple-300 cursor-pointer">
                    Bắt buộc duyệt QC và nộp hồ sơ kết quả
                  </label>
                </div>
              </div>

              {!editTemplateForm.isGate && (
                <div className="flex items-center gap-2.5 pl-1">
                  <input
                    type="checkbox"
                    id="modal-tmpl-active"
                    checked={editTemplateForm.active}
                    onChange={(e) => setEditTemplateForm({ ...editTemplateForm, active: e.target.checked })}
                    className="rounded border-zinc-300 dark:border-zinc-700 text-brand-600 focus:ring-brand-500 h-4 w-4 cursor-pointer"
                  />
                  <label htmlFor="modal-tmpl-active" className="font-bold text-zinc-700 dark:text-zinc-350 cursor-pointer">
                    Kích hoạt sử dụng đầu việc này
                  </label>
                </div>
              )}

              <div className="flex items-center gap-3 pt-3 border-t border-zinc-100 dark:border-zinc-900">
                <button
                  type="button"
                  onClick={closeAllModals}
                  className="flex-1 rounded-lg border border-zinc-200 dark:border-zinc-800 py-2.5 font-semibold text-center hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-650 dark:text-zinc-350 cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  onClick={handleSaveTemplate}
                  disabled={isPending}
                  className="flex-1 rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-semibold py-2.5 shadow cursor-pointer transition-colors"
                >
                  Lưu lại
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
