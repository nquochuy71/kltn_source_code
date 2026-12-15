"use client";

import { useState, useMemo, useTransition } from "react";
import { 
  Network, 
  List,
  Users,
  Plus, 
  Edit, 
  Trash2, 
  AlertTriangle, 
  CheckCircle,
  FolderOpen,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { 
  getDepartmentsAction,
  getEmployeesAction,
  saveDepartmentAction,
  deleteDepartmentAction,
  savePositionAction,
  deletePositionAction,
  type OrganizationPerson,
} from "@/modules/settings/org-actions";
import { DepartmentChart } from "./DepartmentChart";
import { OrganizationPersonPopover } from "./OrganizationPersonPopover";

type DepartmentWithDetails = {
  id: string;
  name: string;
  code: string;
  description: string | null;
  managerId: string | null;
  manager: OrganizationPerson | null;
  positions: { id: string; name: string; code: string; departmentId: string }[];
  _count: { users: number };
};

type Props = {
  initialDepartments: DepartmentWithDetails[];
  initialEmployees: OrganizationPerson[];
  viewerUserId: string;
};


export function OrgConfigurator({ initialDepartments, initialEmployees, viewerUserId }: Props) {
  const [departments, setDepartments] = useState<DepartmentWithDetails[]>(initialDepartments);
  const [employees, setEmployees] = useState<OrganizationPerson[]>(initialEmployees);

  const [departmentView, setDepartmentView] = useState<"list" | "chart">("list");
  const [isPending, startTransition] = useTransition();

  // Selected Department for Editing/Positions
  const [selectedDeptId, setSelectedDeptId] = useState<string | null>(
    departments.length > 0 ? departments[0].id : null
  );

  const activeDept = useMemo(() => {
    return departments.find((d) => d.id === selectedDeptId) || departments[0] || null;
  }, [selectedDeptId, departments]);
  const departmentEmployeeCount = activeDept ? employees.filter(employee => employee.departmentId === activeDept.id).length : 0;

  // Global alerts
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Modals state
  const [isDeptModalOpen, setIsDeptModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<DepartmentWithDetails | null>(null);
  const [deptForm, setDeptForm] = useState({ name: "", code: "", description: "", managerId: "" });

  const [isPosModalOpen, setIsPosModalOpen] = useState(false);
  const [editingPos, setEditingPos] = useState<{ id: string; name: string; code: string } | null>(null);
  const [posForm, setPosForm] = useState({ name: "", code: "", departmentId: "" });


  // Confirmation state
  const [confirmDelete, setConfirmDelete] = useState<{
    type: "dept" | "pos";
    id: string;
    name: string;
  } | null>(null);

  // Refresh helper
  const refreshData = async () => {
    const [depts, emps] = await Promise.all([getDepartmentsAction(), getEmployeesAction()]);
    setDepartments(depts);
    setEmployees(emps);
    return depts;
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // DEPARTMENT HANDLERS
  // ─────────────────────────────────────────────────────────────────────────────
  const openAddDept = () => {
    setEditingDept(null);
    setDeptForm({ name: "", code: "", description: "", managerId: "" });
    setIsDeptModalOpen(true);
  };

  const openEditDept = (dept: DepartmentWithDetails) => {
    setEditingDept(dept);
    setDeptForm({
      name: dept.name,
      code: dept.code,
      description: dept.description ?? "",
      managerId: dept.managerId ?? "",
    });
    setIsDeptModalOpen(true);
  };

  const handleSaveDept = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await saveDepartmentAction(editingDept?.id || null, deptForm);
      if (res.success) {
        setSuccessMsg(res.message ?? "Lưu thành công");
        setIsDeptModalOpen(false);
        const refreshed = await refreshData();
        setSelectedDeptId(refreshed.find((dept) => dept.code === deptForm.code.trim().toUpperCase())?.id ?? null);
      } else {
        setErrorMsg(res.error ?? "Lỗi hệ thống");
      }
    });
  };

  const handleDeleteDept = async (id: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    startTransition(async () => {
      const res = await deleteDepartmentAction(id);
      if (res.success) {
        setSuccessMsg(res.message ?? "Xóa thành công");
        setConfirmDelete(null);
        const refreshed = await refreshData();
        if (selectedDeptId === id) {
          setSelectedDeptId(refreshed[0]?.id ?? null);
        }
      } else {
        setErrorMsg(res.error ?? "Lỗi hệ thống");
        setConfirmDelete(null);
      }
    });
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // POSITION HANDLERS
  // ─────────────────────────────────────────────────────────────────────────────
  const openAddPos = () => {
    if (!activeDept) return;
    setEditingPos(null);
    setPosForm({ name: "", code: "", departmentId: activeDept.id });
    setIsPosModalOpen(true);
  };

  const openEditPos = (pos: { id: string; name: string; code: string; departmentId: string }) => {
    setEditingPos(pos);
    setPosForm({ name: pos.name, code: pos.code, departmentId: pos.departmentId });
    setIsPosModalOpen(true);
  };

  const handleSavePos = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await savePositionAction(editingPos?.id || null, posForm);
      if (res.success) {
        setSuccessMsg(res.message ?? "Lưu thành công");
        setIsPosModalOpen(false);
        await refreshData();
      } else {
        setErrorMsg(res.error ?? "Lỗi hệ thống");
      }
    });
  };

  const handleDeletePos = async (id: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    startTransition(async () => {
      const res = await deletePositionAction(id);
      if (res.success) {
        setSuccessMsg(res.message ?? "Xóa thành công");
        setConfirmDelete(null);
        await refreshData();
      } else {
        setErrorMsg(res.error ?? "Lỗi hệ thống");
        setConfirmDelete(null);
      }
    });
  };

  return (
    <div data-settings-full-width className="space-y-6">
      {/* Title */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-zinc-900 dark:text-white">
          <Network className="h-7 w-7 text-brand-500" />
          <span>Cơ cấu Tổ chức</span>
        </h1>
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Cách xem phòng ban" className="inline-flex rounded-lg border border-zinc-200 bg-white p-1 dark:border-zinc-800 dark:bg-zinc-950">
            {([
              { value: "list", label: "Danh sách", icon: List },
              { value: "chart", label: "Sơ đồ", icon: Network },
            ] as const).map(({ value, label, icon: Icon }) => (
              <button key={value} type="button" aria-pressed={departmentView === value} onClick={() => setDepartmentView(value)} className={cn(
                "inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                departmentView === value ? "bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-400" : "text-zinc-500 hover:bg-zinc-50 dark:hover:bg-zinc-900",
              )}>
                <Icon className="h-4 w-4" />{label}
              </button>
            ))}
          </div>
          <button type="button" disabled={isPending} onClick={openAddDept} className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:opacity-50">
            <Plus className="h-4 w-4" />Tạo mới
          </button>
        </div>
      </div>

      {/* Status Messages */}
      {errorMsg && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/20 border border-red-200/50 p-4 text-xs font-medium text-red-700 dark:text-red-400 flex items-center gap-2 animate-in fade-in slide-in-from-top-2 duration-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="rounded-lg bg-green-50 dark:bg-green-950/20 border border-green-200/50 p-4 text-xs font-medium text-green-700 dark:text-green-400 flex items-center gap-2 animate-in fade-in slide-in-from-top-2 duration-200">
          <CheckCircle className="h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Content Panels */}
      <div>
        <p className="mb-4 text-sm text-zinc-500">{departments.length} phòng ban</p>
        {/* DEPARTMENTS & POSITIONS */}
        {departmentView === "list" && (
          <div className="grid gap-6 lg:grid-cols-3">
            {/* Departments Column */}
            <div className="bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-4 rounded-lg  space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-900 pb-3">
                <span className="text-xs font-bold text-zinc-800 dark:text-zinc-250 uppercase tracking-wider">Danh sách Phòng ban</span>

              </div>

              {departments.length === 0 ? (
                <div className="py-8 text-center text-zinc-400 italic text-xs">Chưa có phòng ban.</div>
              ) : (
                <div className="space-y-1.5 max-h-[500px] overflow-y-auto pr-1">
                  {departments.map((dept) => {
                    const isSelected = dept.id === activeDept?.id;
                    return (
                      <div
                        key={dept.id}
                        className={cn(
                          "group flex items-center justify-between p-3 rounded-lg border cursor-pointer transition-all",
                          isSelected
                            ? "bg-brand-50/70 border-brand-500/20 text-brand-700 dark:bg-brand-950/20 dark:border-brand-500/30 dark:text-brand-400"
                            : "border-transparent hover:bg-zinc-50 dark:hover:bg-zinc-900/50 text-zinc-700 dark:text-zinc-300"
                        )}
                      >
                        <button type="button" onClick={() => setSelectedDeptId(dept.id)} aria-current={isSelected ? "true" : undefined} className="min-w-0 flex-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                          <span className="block truncate text-sm font-medium">{dept.name}</span>
                        </button>

                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 shrink-0 ml-1 transition-opacity">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditDept(dept);
                            }}
                            className="p-1 text-zinc-400 hover:text-brand-500 rounded-lg hover:bg-white dark:hover:bg-zinc-900"
                            title="Sửa"
                          >
                            <Edit className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDelete({ type: "dept", id: dept.id, name: dept.name });
                            }}
                            className="p-1 text-zinc-400 hover:text-red-500 rounded-lg hover:bg-white dark:hover:bg-zinc-900"
                            title="Xóa"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Positions Column (takes 2 cols) */}
            <div className="lg:col-span-2 bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-6 rounded-lg  space-y-6">
              {activeDept ? (
                <>
                  {/* Department Details Header */}
                  <div className="border-b border-zinc-100 dark:border-zinc-900 pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-50">{activeDept.name}</h3>
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                          <Users className="h-3.5 w-3.5" />{departmentEmployeeCount} nhân viên
                        </span>
                      </div>
                      <p className="text-[10px] text-zinc-500 mt-1">
                        {activeDept.description || "Không có mô tả cho phòng ban này."}
                      </p>
                    </div>

                    <div className="flex max-w-full items-center justify-end gap-2 self-end sm:ml-auto sm:self-center">
                      <span className="shrink-0 text-sm text-zinc-500 dark:text-zinc-400">Trưởng phòng:</span>
                      {activeDept.manager ? <div className="min-w-0"><OrganizationPersonPopover person={activeDept.manager} viewerUserId={viewerUserId} align="end" /></div> : <span className="text-sm text-zinc-400">Chưa bổ nhiệm</span>}
                    </div>
                  </div>

                  {/* Positions Section */}
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300">Vị trí làm việc trực thuộc ({activeDept.positions.length})</span>
                      <button
                        onClick={openAddPos}
                        className="flex items-center gap-1 px-3 py-1.5 bg-brand-500 hover:bg-brand-600 text-white rounded-lg text-[10px] font-bold shadow cursor-pointer transition-all"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Thêm Vị trí Mới</span>
                      </button>
                    </div>

                    {activeDept.positions.length === 0 ? (
                      <div className="py-12 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-lg text-center text-zinc-400 italic text-xs">
                        Chưa có vị trí làm việc nào được định nghĩa trong phòng ban này.
                      </div>
                    ) : (
                      <div className="grid gap-4 sm:grid-cols-2">
                        {activeDept.positions.map((pos) => {
                          const posUsers = employees.filter((e) => e.positionId === pos.id);
                          return (
                            <div key={pos.id} className="border border-zinc-200 dark:border-zinc-800 p-4 rounded-lg bg-zinc-50/10 dark:bg-zinc-900/5  transition-all group">
                              <div className="flex items-start justify-between">
                                <div>
                                  <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 block">{pos.name}</span>
                                  <span className="text-[9px] text-zinc-400 font-mono font-semibold block mt-0.5">Mã: {pos.code}</span>
                                </div>

                                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                  <button
                                    onClick={() => openEditPos({ ...pos, departmentId: activeDept.id })}
                                    className="p-1 text-zinc-400 hover:text-brand-500 rounded hover:bg-white dark:hover:bg-zinc-900"
                                    title="Sửa"
                                  >
                                    <Edit className="h-3 w-3" />
                                  </button>
                                  <button
                                    onClick={() => setConfirmDelete({ type: "pos", id: pos.id, name: pos.name })}
                                    className="p-1 text-zinc-400 hover:text-red-500 rounded hover:bg-white dark:hover:bg-zinc-900"
                                    title="Xóa"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              </div>

                              <div className="mt-3 border-t border-zinc-100 dark:border-zinc-900 pt-2.5 space-y-1.5">
                                <span className="text-[9px] font-bold text-zinc-450 uppercase block">Nhân sự giữ vị trí ({posUsers.length})</span>
                                {posUsers.length === 0 ? (
                                  <span className="text-[10px] text-zinc-400 italic block">Chưa có ai</span>
                                ) : (
                                  <div className="space-y-1">
                                    {posUsers.map((u) => (
                                      <OrganizationPersonPopover key={u.id} person={u} viewerUserId={viewerUserId} />
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="py-20 text-center text-zinc-400 italic text-xs">
                  Vui lòng chọn hoặc tạo mới một phòng ban để thiết lập.
                </div>
              )}
            </div>
          </div>
        )}

        {departmentView === "chart" && (
          <DepartmentChart
            departments={departments}
            employees={employees}
            viewerUserId={viewerUserId}
            onSelectDepartment={(id) => { setSelectedDeptId(id); setDepartmentView("list"); }}
          />
        )}

      </div>

      {/* ─────────────────────────────────────────────────────────────────────────────
          MODALS
      ───────────────────────────────────────────────────────────────────────────── */}

      {/* DEPARTMENT MODAL */}
      {isDeptModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <form onSubmit={handleSaveDept} className="bg-white dark:bg-zinc-950 rounded-lg border border-zinc-200 dark:border-zinc-800 shadow-2xl max-w-md w-full overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-5 border-b border-zinc-100 dark:border-zinc-900 flex items-center justify-between">
              <span className="text-sm font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5 uppercase">
                <FolderOpen className="h-4.5 w-4.5 text-brand-500" />
                {editingDept ? "Chỉnh sửa Phòng ban" : "Tạo Phòng ban Mới"}
              </span>
              <button type="button" onClick={() => setIsDeptModalOpen(false)} className="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-450">
                <X className="h-4 w-4" />
              </button>
            </div>
            
            <div className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-zinc-700 dark:text-zinc-350">Mã phòng ban <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  value={deptForm.code}
                  onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })}
                  placeholder="Ví dụ: KETOAN, KINHDOANH"
                  className="w-full px-3.5 py-2 border border-zinc-250 dark:border-zinc-800 rounded-lg bg-zinc-50/50 dark:bg-zinc-900/50 text-xs focus:outline-none focus:ring-1 focus:ring-brand-500 text-zinc-800 dark:text-zinc-200"
                  required
                  disabled={!!editingDept}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-zinc-700 dark:text-zinc-350">Tên phòng ban <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  value={deptForm.name}
                  onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                  placeholder="Ví dụ: Phòng Kế toán & Thuế"
                  className="w-full px-3.5 py-2 border border-zinc-250 dark:border-zinc-800 rounded-lg bg-zinc-50/50 dark:bg-zinc-900/50 text-xs focus:outline-none focus:ring-1 focus:ring-brand-500 text-zinc-800 dark:text-zinc-200"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-zinc-700 dark:text-zinc-350">Trưởng phòng phụ trách</label>
                <select
                  value={deptForm.managerId}
                  onChange={(e) => setDeptForm({ ...deptForm, managerId: e.target.value })}
                  className="w-full px-3.5 py-2 border border-zinc-250 dark:border-zinc-800 rounded-lg bg-zinc-50/50 dark:bg-zinc-900/50 text-xs focus:outline-none focus:ring-1 focus:ring-brand-500 text-zinc-800 dark:text-zinc-200 cursor-pointer"
                >
                  <option value="">-- Chưa bổ nhiệm --</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>{e.name} ({e.email})</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-zinc-700 dark:text-zinc-350">Mô tả phòng ban</label>
                <textarea
                  value={deptForm.description}
                  onChange={(e) => setDeptForm({ ...deptForm, description: e.target.value })}
                  placeholder="Nhập mô tả nhiệm vụ của phòng ban..."
                  rows={3}
                  className="w-full px-3.5 py-2 border border-zinc-250 dark:border-zinc-800 rounded-lg bg-zinc-50/50 dark:bg-zinc-900/50 text-xs focus:outline-none focus:ring-1 focus:ring-brand-500 text-zinc-800 dark:text-zinc-200 resize-none"
                />
              </div>
            </div>

            <div className="p-4 border-t border-zinc-100 dark:border-zinc-900 bg-zinc-50/50 dark:bg-zinc-900/10 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsDeptModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-850 hover:bg-white dark:hover:bg-zinc-900 font-bold text-xs text-zinc-700 dark:text-zinc-350 cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="px-4 py-2 rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-bold text-xs  cursor-pointer transition-all"
              >
                {isPending ? "Đang xử lý..." : "Lưu lại"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* POSITION MODAL */}
      {isPosModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <form onSubmit={handleSavePos} className="bg-white dark:bg-zinc-950 rounded-lg border border-zinc-200 dark:border-zinc-800 shadow-2xl max-w-md w-full overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-5 border-b border-zinc-100 dark:border-zinc-900 flex items-center justify-between">
              <span className="text-sm font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5 uppercase">
                <Network className="h-4.5 w-4.5 text-brand-500" />
                {editingPos ? "Chỉnh sửa Vị trí làm việc" : "Tạo Vị trí Mới"}
              </span>
              <button type="button" onClick={() => setIsPosModalOpen(false)} className="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-450">
                <X className="h-4 w-4" />
              </button>
            </div>
            
            <div className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-zinc-700 dark:text-zinc-350">Phòng ban quản lý</label>
                <select
                  value={posForm.departmentId}
                  onChange={(e) => setPosForm({ ...posForm, departmentId: e.target.value })}
                  className="w-full px-3.5 py-2 border border-zinc-250 dark:border-zinc-800 rounded-lg bg-zinc-50/50 dark:bg-zinc-900/50 text-xs focus:outline-none focus:ring-1 focus:ring-brand-500 text-zinc-850 dark:text-zinc-300 cursor-pointer"
                  disabled
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-zinc-700 dark:text-zinc-350">Mã vị trí làm việc <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  value={posForm.code}
                  onChange={(e) => setPosForm({ ...posForm, code: e.target.value })}
                  placeholder="Ví dụ: KETOAN_TRUONG, CHUYENVIEN"
                  className="w-full px-3.5 py-2 border border-zinc-250 dark:border-zinc-800 rounded-lg bg-zinc-50/50 dark:bg-zinc-900/50 text-xs focus:outline-none focus:ring-1 focus:ring-brand-500 text-zinc-800 dark:text-zinc-200"
                  required
                  disabled={!!editingPos}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-zinc-700 dark:text-zinc-350">Tên vị trí làm việc <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  value={posForm.name}
                  onChange={(e) => setPosForm({ ...posForm, name: e.target.value })}
                  placeholder="Ví dụ: Kế toán trưởng, Chuyên viên thuế"
                  className="w-full px-3.5 py-2 border border-zinc-250 dark:border-zinc-800 rounded-lg bg-zinc-50/50 dark:bg-zinc-900/50 text-xs focus:outline-none focus:ring-1 focus:ring-brand-500 text-zinc-800 dark:text-zinc-200"
                  required
                />
              </div>
            </div>

            <div className="p-4 border-t border-zinc-100 dark:border-zinc-900 bg-zinc-50/50 dark:bg-zinc-900/10 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsPosModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-850 hover:bg-white dark:hover:bg-zinc-900 font-bold text-xs text-zinc-700 dark:text-zinc-350 cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="px-4 py-2 rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-bold text-xs  cursor-pointer transition-all"
              >
                {isPending ? "Đang xử lý..." : "Lưu lại"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CONFIRM DELETE MODAL */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-zinc-950 rounded-lg border border-zinc-200 dark:border-zinc-800 shadow-2xl max-w-sm w-full overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-5 border-b border-zinc-100 dark:border-zinc-900 flex items-center justify-between">
              <span className="text-sm font-bold text-red-600 dark:text-red-400 flex items-center gap-1.5 uppercase">
                <AlertTriangle className="h-4.5 w-4.5" />
                Cảnh báo Xóa
              </span>
              <button type="button" onClick={() => setConfirmDelete(null)} className="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-450">
                <X className="h-4 w-4" />
              </button>
            </div>
            
            <div className="p-5 space-y-2">
              <p className="text-xs text-zinc-650 dark:text-zinc-350 font-semibold leading-relaxed">
                Bạn có chắc chắn muốn xóa {confirmDelete.type === "dept" ? "phòng ban" : "vị trí"}:
                <strong className="text-zinc-900 dark:text-zinc-100 block mt-1 font-bold">&quot;{confirmDelete.name}&quot;?</strong>
              </p>
              <p className="text-[10px] text-red-500 leading-tight">
                * Thao tác này không thể khôi phục và chỉ thực hiện được nếu không có nhân sự nào đang liên kết trực tiếp.
              </p>
            </div>

            <div className="p-4 border-t border-zinc-100 dark:border-zinc-900 bg-zinc-50/50 dark:bg-zinc-900/10 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-3.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-850 hover:bg-white dark:hover:bg-zinc-900 font-bold text-xs text-zinc-700 dark:text-zinc-350 cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={() => {
                  if (confirmDelete.type === "dept") handleDeleteDept(confirmDelete.id);
                  else if (confirmDelete.type === "pos") handleDeletePos(confirmDelete.id);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-red-650 hover:bg-red-700 text-white font-bold text-xs shadow cursor-pointer transition-all"
              >
                {isPending ? "Đang xử lý..." : "Xác nhận xóa"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
