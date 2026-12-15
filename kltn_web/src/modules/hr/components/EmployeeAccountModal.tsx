"use client";

import React, { useMemo, useState } from "react";
import { UserPlus, Edit3, X, Lock, Shield, Briefcase, Eye, EyeOff, RefreshCw } from "lucide-react";
import type { Role } from "@prisma/client";
import { toast } from "sonner";
import { erpButtonClass } from "@/components/ui/erp-button";
import { DateField } from "@/components/ui/date-field";
import { createUserAction, updateUserAction, type AdminUserItem, type CreateUserInput, type UpdateUserInput } from "@/modules/admin/user-actions";
import { ROLE_INFO } from "@/modules/admin/user-role-info";

export type EmployeeAccountModalProps = {
  employee?: AdminUserItem;
  users: Pick<AdminUserItem, "id" | "name" | "role" | "email">[];
  departments: { id: string; name: string; code?: string }[];
  positions: { id: string; name: string; code?: string; departmentId?: string | null }[];
  onClose: () => void;
  onSaved: () => void | Promise<void>;
};
type EmployeeFormValues = { [K in keyof Required<CreateUserInput>]: NonNullable<CreateUserInput[K]> };

const profileDateFieldClassName = "[&>input]:h-auto [&>input]:pl-3.5 [&>button]:h-full";

export function EmployeeAccountModal({ employee, users, departments, positions, onClose, onSaved }: EmployeeAccountModalProps) {
  const modalMode = employee ? "edit" : "create";
  const editingUserId = employee?.id ?? null;
  const [activeFormTab, setActiveFormTab] = useState<"account" | "org" | "profile">("account");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [formData, setFormData] = useState<EmployeeFormValues>(() => {
    if (employee) {
      const u = employee;
      return {
        name: u.name,
        email: u.email,
        password: "", // Không cần khi sửa
        role: u.role,
        active: u.active,
        departmentId: u.departmentId || "",
        positionId: u.positionId || "",
        supervisorId: u.supervisorId || "",
        code: u.profile?.code || "",
        phone: u.profile?.phone || "",
        idNumber: u.profile?.idNumber || "",
        birthday: u.profile?.birthday || "",
        hireDate: u.profile?.hireDate || new Date().toISOString().split("T")[0],
        contractType: u.profile?.contractType || "Chính thức",
        employmentType: u.profile?.employmentType || "Toàn thời gian",
        address: u.profile?.address || "",
      };
    }
    const randomCode = `NV${new Date().getFullYear().toString().slice(-2)}${Math.floor(1000 + Math.random() * 9000)}`;
    return {
      name: "",
      email: "",
      password: "",
      role: "ACCOUNTANT",
      active: true,
      departmentId: departments[0]?.id || "",
      positionId: positions.find(position => !position.departmentId || position.departmentId === departments[0]?.id)?.id || "",
      supervisorId: "",
      code: randomCode,
      phone: "",
      idNumber: "",
      birthday: "",
      hireDate: new Date().toISOString().split("T")[0],
      contractType: "Chính thức",
      employmentType: "Toàn thời gian",
      address: "",
    };
  });

  // Positions filtered by department in form
  const availablePositions = useMemo(() => {
    if (!formData.departmentId) return positions;
    return positions.filter(
      (p) => !p.departmentId || p.departmentId === formData.departmentId
    );
  }, [positions, formData.departmentId]);

  // Submit Create or Edit
  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      toast.error("Vui lòng nhập Họ và tên nhân viên");
      setActiveFormTab("account");
      return;
    }
    if (!formData.email.trim() || !formData.email.includes("@")) {
      toast.error("Vui lòng nhập email hợp lệ");
      setActiveFormTab("account");
      return;
    }

    setIsSubmitting(true);
    try {
      if (modalMode === "create") {
        if (!formData.password || formData.password.length < 6) {
          toast.error("Mật khẩu ban đầu phải có tối thiểu 6 ký tự");
          setActiveFormTab("account");
          setIsSubmitting(false);
          return;
        }

        const input: CreateUserInput = {
          name: formData.name,
          email: formData.email,
          password: formData.password,
          role: formData.role,
          active: formData.active,
          departmentId: formData.departmentId || null,
          positionId: formData.positionId || null,
          supervisorId: formData.supervisorId || null,
          code: formData.code || null,
          phone: formData.phone || null,
          idNumber: formData.idNumber || null,
          birthday: formData.birthday || null,
          hireDate: formData.hireDate || null,
          contractType: formData.contractType || null,
          employmentType: formData.employmentType || null,
          address: formData.address || null,
        };

        const res = await createUserAction(input);
        if (res.success) {
          toast.success("Thêm nhân viên và khởi tạo tài khoản thành công!");
          onClose();
          await onSaved();
        } else {
          toast.error(res.error || "Thêm nhân viên thất bại");
        }
      } else {
        // Edit mode
        if (!editingUserId) return;
        const input: UpdateUserInput = {
          id: editingUserId,
          name: formData.name,
          email: formData.email,
          role: formData.role,
          active: formData.active,
          departmentId: formData.departmentId || null,
          positionId: formData.positionId || null,
          supervisorId: formData.supervisorId || null,
          code: formData.code || null,
          phone: formData.phone || null,
          idNumber: formData.idNumber || null,
          birthday: formData.birthday || null,
          hireDate: formData.hireDate || null,
          contractType: formData.contractType || null,
          employmentType: formData.employmentType || null,
          address: formData.address || null,
        };

        const res = await updateUserAction(input);
        if (res.success) {
          toast.success("Cập nhật thông tin nhân viên thành công!");
          onClose();
          await onSaved();
        } else {
          toast.error(res.error || "Cập nhật nhân viên thất bại");
        }
      }
    } catch {
      toast.error("Có lỗi xảy ra khi xử lý thông tin");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div role="dialog" aria-modal="true" aria-labelledby="employee-account-title" className="relative w-full max-w-2xl bg-white dark:bg-zinc-900 rounded-lg shadow-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden flex flex-col max-h-[90vh]">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-850/50">
              <div className="flex items-center gap-3">
                <div className="text-zinc-500 dark:text-zinc-400">
                  {modalMode === "create" ? (
                    <UserPlus className="h-5 w-5" />
                  ) : (
                    <Edit3 className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <h3 id="employee-account-title" className="text-base font-bold text-zinc-900 dark:text-white">
                    {modalMode === "create"
                      ? "Thêm Nhân Viên & Tạo Tài Khoản Mới"
                      : `Chỉnh Sửa Nhân Viên: ${formData.name}`}
                  </h3>
                  <p className="text-xs text-zinc-500">
                    {modalMode === "create"
                      ? "Khởi tạo tài khoản đăng nhập đồng thời với hồ sơ nhân sự"
                      : "Cập nhật tài khoản, quyền hạn và hồ sơ nhân sự"}
                  </p>
                </div>
              </div>

              <button
                type="button"
                aria-label="Đóng biểu mẫu nhân viên"
                disabled={isSubmitting}
                onClick={() => onClose()}
                className="rounded-lg p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Tabs */}
            <div className="flex items-center gap-2 px-6 pt-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/30 dark:bg-zinc-850/20">
              <button
                type="button"
                onClick={() => setActiveFormTab("account")}
                className={`flex items-center gap-2 px-3.5 py-2 text-xs font-bold border-b-2 transition-colors ${
                  activeFormTab === "account"
                    ? "border-brand-600 text-brand-600 dark:text-brand-400"
                    : "border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-300"
                }`}
              >
                <Lock className="h-3.5 w-3.5" />
                <span>1. Tài Khoản & Đăng Nhập</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveFormTab("org")}
                className={`flex items-center gap-2 px-3.5 py-2 text-xs font-bold border-b-2 transition-colors ${
                  activeFormTab === "org"
                    ? "border-brand-600 text-brand-600 dark:text-brand-400"
                    : "border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-300"
                }`}
              >
                <Shield className="h-3.5 w-3.5" />
                <span>2. Nhóm Quyền & Cơ Cấu</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveFormTab("profile")}
                className={`flex items-center gap-2 px-3.5 py-2 text-xs font-bold border-b-2 transition-colors ${
                  activeFormTab === "profile"
                    ? "border-brand-600 text-brand-600 dark:text-brand-400"
                    : "border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-300"
                }`}
              >
                <Briefcase className="h-3.5 w-3.5" />
                <span>3. Hồ Sơ Nhân Sự</span>
              </button>
            </div>

            {/* Form Body */}
            <form onSubmit={handleSubmitForm} className="flex-1 overflow-y-auto p-6 space-y-4">
              {/* ── TAB 1: TÀI KHOẢN & ĐĂNG NHẬP ── */}
              {activeFormTab === "account" && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                        Họ và Tên Nhân Viên <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="VD: Nguyễn Văn An"
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-850 px-3.5 py-2 text-sm text-zinc-900 dark:text-white focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                        Email Đăng Nhập <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="email"
                        required
                        placeholder="VD: an.nguyen@dhp.vn"
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-850 px-3.5 py-2 text-sm text-zinc-900 dark:text-white focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                      />
                    </div>
                  </div>

                  {modalMode === "create" && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                          Mật Khẩu Khởi Tạo <span className="text-rose-500">*</span>
                        </label>
                      </div>
                      <div className="relative">
                        <input
                          type={showPassword ? "text" : "password"}
                          required
                          value={formData.password}
                          onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-850 pl-3.5 pr-10 py-2 text-sm text-zinc-900 dark:text-white focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-3 top-2.5 text-zinc-400 hover:text-zinc-600"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      <p className="text-[11px] text-zinc-500">
                        Nhân viên có thể đăng nhập ngay bằng email và mật khẩu này.
                      </p>
                    </div>
                  )}

                  <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800">
                    <label className="flex items-center gap-3 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={formData.active}
                        onChange={(e) => setFormData({ ...formData, active: e.target.checked })}
                        className="h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500"
                      />
                      <div>
                        <span className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                          Kích hoạt tài khoản ngay
                        </span>
                        <p className="text-xs text-zinc-500">
                          Tài khoản có thể đăng nhập và truy cập các chức năng được phân quyền
                        </p>
                      </div>
                    </label>
                  </div>
                </div>
              )}

              {/* ── TAB 2: VAI TRÒ & CƠ CẤU ── */}
              {activeFormTab === "org" && (
                <div className="space-y-4">
                  {/* Radio Group Role */}
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                      Nhóm Quyền Chính <span className="text-rose-500">*</span>
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {(Object.keys(ROLE_INFO) as Role[]).map((rKey) => {
                        const rMeta = ROLE_INFO[rKey];
                        const isSelected = formData.role === rKey;
                        return (
                          <div
                            key={rKey}
                            onClick={() => setFormData({ ...formData, role: rKey })}
                            className={`p-3 rounded-lg border cursor-pointer transition-all flex flex-col justify-between gap-1 ${
                              isSelected
                                ? "border-brand-600 bg-brand-50/40 dark:bg-brand-950/20 ring-1 ring-brand-600"
                                : "border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 bg-white dark:bg-zinc-850"
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span
                                className={`text-xs font-bold px-2 py-0.5 rounded ${rMeta.badgeClass}`}
                              >
                                {rMeta.label}
                              </span>
                              <input
                                type="radio"
                                name="role"
                                checked={isSelected}
                                onChange={() => setFormData({ ...formData, role: rKey })}
                                className="text-brand-600 focus:ring-brand-500 h-4 w-4"
                              />
                            </div>
                            <p className="text-[11px] text-zinc-500 mt-1">{rMeta.desc}</p>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Phòng Ban & Vị Trí */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-zinc-100 dark:border-zinc-800">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                        Khối / Phòng Ban Trực Thuộc
                      </label>
                      <select
                        value={formData.departmentId}
                        onChange={(e) => setFormData({ ...formData, departmentId: e.target.value, positionId: "" })}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-850 px-3.5 py-2 text-sm text-zinc-900 dark:text-white focus:border-brand-500 focus:outline-none"
                      >
                        <option value="">-- Chưa gán phòng ban --</option>
                        {departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                        Vị Trí Công Việc
                      </label>
                      <select
                        value={formData.positionId}
                        onChange={(e) => setFormData({ ...formData, positionId: e.target.value })}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-850 px-3.5 py-2 text-sm text-zinc-900 dark:text-white focus:border-brand-500 focus:outline-none"
                      >
                        <option value="">-- Chọn vị trí --</option>
                        {availablePositions.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>


                  <div className="space-y-1.5 pt-3 border-t border-zinc-100 dark:border-zinc-800">
                    <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                      Cấp Trên Trực Tiếp (Supervisor)
                    </label>
                    <select
                      value={formData.supervisorId}
                      onChange={(e) => setFormData({ ...formData, supervisorId: e.target.value })}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-850 px-3.5 py-2 text-sm text-zinc-900 dark:text-white focus:border-brand-500 focus:outline-none"
                    >
                      <option value="">-- Không có (Cấp cao nhất / Trực thuộc CEO) --</option>
                      {users
                        .filter((u) => u.id !== editingUserId)
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name} ({ROLE_INFO[u.role]?.label || u.role}) - {u.email}
                          </option>
                        ))}
                    </select>
                    <p className="text-[11px] text-zinc-500">
                      Người quản lý sẽ xem được toàn bộ khách hàng và công việc của nhân viên này và toàn bộ cấp dưới thuộc nhánh.
                    </p>
                  </div>
                </div>
              )}

              {/* ── TAB 3: HỒ SƠ NHÂN SỰ ── */}
              {activeFormTab === "profile" && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                        Mã Nhân Viên (Code)
                      </label>
                      <input
                        type="text"
                        placeholder="VD: NV24001"
                        value={formData.code}
                        onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-850 px-3.5 py-2 text-sm text-zinc-900 dark:text-white font-mono focus:border-brand-500 focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                        Số Điện Thoại
                      </label>
                      <input
                        type="tel"
                        placeholder="VD: 0987654321"
                        value={formData.phone}
                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-850 px-3.5 py-2 text-sm text-zinc-900 dark:text-white focus:border-brand-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                        Số CCCD / CMND
                      </label>
                      <input
                        type="text"
                        placeholder="VD: 079201000123"
                        value={formData.idNumber}
                        onChange={(e) => setFormData({ ...formData, idNumber: e.target.value })}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-850 px-3.5 py-2 text-sm text-zinc-900 dark:text-white focus:border-brand-500 focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                        Ngày Sinh
                      </label>
                      <DateField
                        value={formData.birthday}
                        onChange={(value) => setFormData({ ...formData, birthday: value })}
                        className={profileDateFieldClassName}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                        Ngày Vào Làm
                      </label>
                      <DateField
                        value={formData.hireDate}
                        onChange={(value) => setFormData({ ...formData, hireDate: value })}
                        className={profileDateFieldClassName}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                        Trạng Thái Làm Việc
                      </label>
                      <select
                        value={formData.contractType}
                        onChange={(e) => setFormData({ ...formData, contractType: e.target.value })}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-850 px-3.5 py-2 text-sm text-zinc-900 dark:text-white focus:border-brand-500 focus:outline-none"
                      >
                        <option value="Chính thức">Chính thức</option>
                        <option value="Thử việc">Thử việc</option>
                        <option value="Cộng tác viên">Cộng tác viên</option>
                        <option value="Học việc / Thực tập">Học việc / Thực tập</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                        Hình Thức Làm Việc
                      </label>
                      <select
                        value={formData.employmentType}
                        onChange={(e) => setFormData({ ...formData, employmentType: e.target.value })}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-850 px-3.5 py-2 text-sm text-zinc-900 dark:text-white focus:border-brand-500 focus:outline-none"
                      >
                        <option value="Toàn thời gian">Toàn thời gian</option>
                        <option value="Bán thời gian">Bán thời gian</option>
                        <option value="Thực tập sinh">Thực tập sinh</option>
                      </select>
                    </div>

                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                      Địa Chỉ Thường Trú
                    </label>
                    <input
                      type="text"
                      placeholder="VD: 123 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP.HCM"
                      value={formData.address}
                      onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-850 px-3.5 py-2 text-sm text-zinc-900 dark:text-white focus:border-brand-500 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {/* Form Actions */}
              <div className="flex items-center justify-between pt-4 border-t border-zinc-200 dark:border-zinc-800">
                <div className="text-xs text-zinc-400">
                  {modalMode === "create" && "Mật khẩu do người quản trị đặt"}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onClose()}
                    disabled={isSubmitting}
                    className="px-4 py-2 rounded-lg text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  >
                    Hủy bỏ
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className={erpButtonClass("primary", "sm")}
                  >
                    {isSubmitting && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                    <span>{modalMode === "create" ? "Tạo Nhân Viên" : "Lưu Thay Đổi"}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
  );
}
