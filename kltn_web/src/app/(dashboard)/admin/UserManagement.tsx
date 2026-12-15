"use client";

import React, { useState, useMemo } from "react";
import { 
  Users, 
  UserPlus, 
  Search, 
  KeyRound, 
  Trash2, 
  Edit3, 
  Building2, 
  Check,
  CheckCircle2, 
  RotateCcw,
  Eye,
  EyeOff,
  UserX,
  AlertTriangle,
  X,
  RefreshCw,} from "lucide-react";
import { toast } from "sonner";
import type { Role } from "@prisma/client";
import { ROLE_INFO } from "@/modules/admin/user-role-info";
import { EmployeeAccountModal } from "@/modules/hr/components/EmployeeAccountModal";
import { erpButtonClass } from "@/components/ui/erp-button";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { TablePagination } from "@/components/ui/table-pagination";
import { UserProfilePopover } from "@/components/ui/UserProfilePopover";
import { 
  AdminUserItem, 
  deleteUserAction, 
  toggleUserActiveAction, 
  resetUserPasswordAction,
  getUsersAdminAction
} from "@/modules/admin/user-actions";

interface UserManagementProps {
  initialUsers: AdminUserItem[];
  departments: { id: string; name: string; code?: string }[];
  positions: { id: string; name: string; code?: string; departmentId?: string | null }[];
  currentUserId: string;
  currentUserRole: Role;
}

export function UserManagement({
  initialUsers,
  departments,
  positions,
  currentUserId,
  currentUserRole,
}: UserManagementProps) {
  const [users, setUsers] = useState<AdminUserItem[]>(initialUsers);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Search & Filters
  const [searchTerm, setSearchTerm] = useState("");
  const [deptFilter, setDeptFilter] = useState<string>("ALL");
  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AdminUserItem | null>(null);

  // Reset Password Modal State
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [userForReset, setUserForReset] = useState<AdminUserItem | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  // Delete Confirm Modal State
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [userToDelete, setUserToDelete] = useState<AdminUserItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Refresh data from server action
  const reloadData = async () => {
    setIsRefreshing(true);
    try {
      const res = await getUsersAdminAction();
      if (res.success && res.data) {
        setUsers(res.data.users);
      } else {
        toast.error(res.error || "Không thể tải lại danh sách");
      }
    } catch {
      toast.error("Lỗi kết nối khi tải danh sách");
    } finally {
      setIsRefreshing(false);
    }
  };

  // KPIs
  const totalCount = users.length;
  const activeCount = users.filter((u) => u.active).length;
  const lockedCount = totalCount - activeCount;
  const uniqueDeptCount = new Set(users.map((u) => u.departmentId).filter(Boolean)).size;

  // Filtered list
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const q = searchTerm.toLowerCase().trim();
      const matchSearch =
        !q ||
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.profile?.code && u.profile.code.toLowerCase().includes(q)) ||
        (u.profile?.phone && u.profile.phone.toLowerCase().includes(q));

      const matchDept = deptFilter === "ALL" || u.departmentId === deptFilter;
      const matchRole = roleFilter === "ALL" || u.role === roleFilter;
      const matchStatus =
        statusFilter === "ALL" ||
        (statusFilter === "ACTIVE" && u.active) ||
        (statusFilter === "INACTIVE" && !u.active);

      return matchSearch && matchDept && matchRole && matchStatus;
    });
  }, [users, searchTerm, deptFilter, roleFilter, statusFilter]);

  const currentPage = Math.min(page, Math.max(1, Math.ceil(filteredUsers.length / pageSize)));
  const visibleUsers = filteredUsers.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const openCreateModal = () => { setEditingUser(null); setIsModalOpen(true); };
  const openEditModal = (user: AdminUserItem) => { setEditingUser(user); setIsModalOpen(true); };

  // Toggle active
  const handleToggleActive = async (u: AdminUserItem) => {
    if (u.id === currentUserId && u.active) {
      toast.warning("Bạn không thể tự đóng tài khoản của chính mình");
      return;
    }

    const nextState = !u.active;
    // Optimistic UI update
    setUsers((prev) =>
      prev.map((item) => (item.id === u.id ? { ...item, active: nextState } : item))
    );

    try {
      const res = await toggleUserActiveAction(u.id, nextState);
      if (res.success) {
        toast.success(
          nextState
            ? `Đã kích hoạt tài khoản của ${u.name}`
            : `Đã đóng tài khoản của ${u.name}`
        );
      } else {
        // Rollback
        setUsers((prev) =>
          prev.map((item) => (item.id === u.id ? { ...item, active: !nextState } : item))
        );
        toast.error(res.error || "Không thể cập nhật trạng thái tài khoản");
      }
    } catch {
      // Rollback
      setUsers((prev) =>
        prev.map((item) => (item.id === u.id ? { ...item, active: !nextState } : item))
      );
      toast.error("Lỗi khi kết nối máy chủ");
    }
  };

  // Open reset password modal
  const openResetPasswordModal = (u: AdminUserItem) => {
    setUserForReset(u);
    setNewPassword("");
    setShowPassword(false);
    setIsResetModalOpen(true);
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userForReset) return;
    if (!newPassword || newPassword.length < 6) {
      toast.error("Mật khẩu phải có tối thiểu 6 ký tự");
      return;
    }

    setIsResetting(true);
    try {
      const res = await resetUserPasswordAction(userForReset.id, newPassword);
      if (res.success) {
        toast.success(`Đã đổi mật khẩu thành công cho ${userForReset.name}`);
        setIsResetModalOpen(false);
      } else {
        toast.error(res.error || "Đổi mật khẩu thất bại");
      }
    } catch {
      toast.error("Lỗi khi kết nối máy chủ");
    } finally {
      setIsResetting(false);
    }
  };

  // Open delete modal
  const openDeleteModal = (u: AdminUserItem) => {
    if (u.id === currentUserId) {
      toast.error("Bạn không thể tự xóa tài khoản của chính mình");
      return;
    }
    setUserToDelete(u);
    setIsDeleteModalOpen(true);
  };

  const handleDeleteUser = async () => {
    if (!userToDelete) return;
    setIsDeleting(true);
    try {
      const res = await deleteUserAction(userToDelete.id);
      if (res.success) {
        toast.success(`Đã xóa mềm nhân sự ${userToDelete.name}`);
        setIsDeleteModalOpen(false);
        await reloadData();
      } else {
        toast.error(res.error || "Không thể xóa nhân sự này");
      }
    } catch {
      toast.error("Lỗi kết nối máy chủ");
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* ── Top Header & KPI Overview ── */}
      <div className="grid grid-cols-1 overflow-hidden border-y border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 sm:grid-cols-2 lg:grid-cols-4">
        <div className="border-b border-zinc-200 p-4 dark:border-zinc-800 sm:border-r lg:border-b-0">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
              Tổng Nhân Sự
            </span>
            <div className="text-zinc-400">
              <Users className="h-5 w-5" />
            </div>
          </div>
          <div className="text-2xl font-extrabold text-zinc-900 dark:text-white mt-2">
            {totalCount}
          </div>
          <p className="text-xs text-zinc-500 mt-1">Tài khoản nhân sự trong hệ thống</p>
        </div>

        <div className="border-b border-zinc-200 p-4 dark:border-zinc-800 lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
              Active
            </span>
            <div className="text-zinc-400">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </div>
          <div className="text-2xl font-extrabold text-zinc-900 dark:text-white mt-2">
            {activeCount}
          </div>
          <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-1">
            Có quyền đăng nhập và làm việc
          </p>
        </div>

        <div className="border-b border-zinc-200 p-4 dark:border-zinc-800 sm:border-b-0 sm:border-r">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
              Đã Đóng
            </span>
            <div className="text-zinc-400">
              <UserX className="h-5 w-5" />
            </div>
          </div>
          <div className="text-2xl font-extrabold text-zinc-900 dark:text-white mt-2">
            {lockedCount}
          </div>
          <p className="text-xs text-rose-600 dark:text-rose-400 mt-1">
            Tạm dừng truy cập hệ thống
          </p>
        </div>

        <div className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
              Khối / Phòng Ban
            </span>
            <div className="text-zinc-400">
              <Building2 className="h-5 w-5" />
            </div>
          </div>
          <div className="text-2xl font-extrabold text-zinc-900 dark:text-white mt-2">
            {uniqueDeptCount} / {departments.length}
          </div>
          <p className="text-xs text-blue-600 dark:text-blue-400 mt-1">
            Phòng ban có bố trí nhân sự
          </p>
        </div>
      </div>

      {/* ── Action Bar & Filters ── */}
      <div className="rounded-lg border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4  space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-zinc-400" />
            <input
              type="text"
              placeholder="Tìm theo Họ tên, Email, Mã NV (NV24...), SĐT..."
              value={searchTerm}
              onChange={(e) => { setSearchTerm(e.target.value); setPage(1); }}
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-850 pl-10 pr-4 py-2 text-sm text-zinc-900 dark:text-white focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
            {searchTerm && (
              <button
                onClick={() => { setSearchTerm(""); setPage(1); }}
                className="absolute right-3 top-2.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={reloadData}
              disabled={isRefreshing}
              title="Tải lại danh sách"
              className="flex items-center justify-center h-9 w-9 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-300 transition-colors"
            >
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
            </button>

            <button
              onClick={openCreateModal}
              className={erpButtonClass("primary", "sm")}
            >
              <UserPlus className="h-4 w-4" />
              <span>Thêm Nhân Viên Mới</span>
            </button>
          </div>
        </div>

        {/* Filter Dropdowns */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-zinc-100 dark:border-zinc-800/60">
          <select
            value={deptFilter}
            onChange={(e) => { setDeptFilter(e.target.value); setPage(1); }}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-850 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-200 font-medium focus:border-brand-500 focus:outline-none"
          >
            <option value="ALL">-- Tất cả Phòng Ban ({departments.length}) --</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} {d.code ? `(${d.code})` : ""}
              </option>
            ))}
          </select>

          <select
            value={roleFilter}
            onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-850 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-200 font-medium focus:border-brand-500 focus:outline-none"
          >
            <option value="ALL">-- Tất cả Nhóm Quyền Chính (6 nhóm) --</option>
            {Object.entries(ROLE_INFO).map(([key, val]) => (
              <option key={key} value={key}>
                {val.label}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-850 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-200 font-medium focus:border-brand-500 focus:outline-none"
          >
            <option value="ALL">-- Trạng thái Tài khoản --</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Đóng</option>
          </select>

          {(searchTerm || deptFilter !== "ALL" || roleFilter !== "ALL" || statusFilter !== "ALL") && (
            <button
              onClick={() => {
                setSearchTerm("");
                setDeptFilter("ALL");
                setRoleFilter("ALL");
                setStatusFilter("ALL");
                setPage(1);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 transition-colors"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Xóa bộ lọc</span>
            </button>
          )}

          <div className="ml-auto flex items-center gap-3 text-xs text-zinc-500 font-medium">
            <span className="hidden sm:inline-flex items-center gap-1.5">
              Nhóm quyền chính của bạn: <strong className="text-zinc-800 dark:text-zinc-200">{ROLE_INFO[currentUserRole]?.label || currentUserRole}</strong>
            </span>
            <span>
              Hiển thị <span className="font-bold text-zinc-900 dark:text-white">{filteredUsers.length}</span> / {totalCount} nhân sự
            </span>
          </div>
        </div>
      </div>

      {/* ── Main Users Table ── */}
      <div className="rounded-lg border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden ">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-zinc-600 dark:text-zinc-400">
            <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/75 dark:bg-zinc-850/50 text-[11px] uppercase tracking-wider font-semibold text-zinc-500 dark:text-zinc-400">
              <tr>
                <th className="px-5 py-3.5">Tên</th>
                <th className="px-5 py-3.5">Tên đăng nhập</th>
                <th className="px-5 py-3.5">Phòng Ban</th>
                <th className="px-5 py-3.5 text-center">Trạng Thái</th>
                <th className="px-5 py-3.5 text-right">Thao Tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/80 dark:divide-zinc-800">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-zinc-400">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Users className="h-8 w-8 text-zinc-300 dark:text-zinc-600" />
                      <p className="text-sm font-medium">Không tìm thấy nhân viên nào phù hợp</p>
                      <p className="text-xs text-zinc-500">Hãy thử thay đổi từ khóa tìm kiếm hoặc bộ lọc.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                visibleUsers.map((u) => {
                  const isSelf = u.id === currentUserId;
                  const avatarUrl = u.profile?.avatarKey ? `/api/users/${encodeURIComponent(u.id)}/avatar` : null;

                  return (
                    <tr
                      key={u.id}
                      className="hover:bg-zinc-50/60 dark:hover:bg-zinc-850/40 transition-colors"
                    >
                      {/* Tên và ảnh đại diện */}
                      <td className="px-5 py-3.5">
                        <UserProfilePopover
                          assignee={{ id: u.id, name: u.name, email: u.email, role: u.role, department: u.departmentName, position: u.positionName, avatarUrl }}
                          viewerUserId={currentUserId}
                          trigger={
                            <div className="flex items-center gap-3 cursor-pointer group text-left">
                              <UserAvatar name={u.name} avatarUrl={avatarUrl} className="h-10 w-10 bg-white text-sm" imageSizes="40px" />
                              <span className="font-bold text-zinc-900 group-hover:text-brand-600 group-hover:underline transition-colors">
                                {u.name}
                              </span>
                            </div>
                          }
                        />
                      </td>

                      <td className="px-5 py-3.5 text-zinc-700">{u.email}</td>

                      <td className="px-5 py-3.5 text-zinc-700">{u.departmentName || "Chưa gán phòng ban"}</td>

                      <td className="px-5 py-3.5 text-center">
                        <button
                          onClick={() => handleToggleActive(u)}
                          disabled={isSelf && u.active}
                          title={
                            isSelf
                              ? "Không thể đóng tài khoản của chính mình"
                              : u.active
                              ? "Nhấn để đóng tài khoản"
                              : "Nhấn để kích hoạt tài khoản"
                          }
                          aria-label={u.active ? "Tài khoản Active, nhấn để đóng" : "Tài khoản đã đóng, nhấn để kích hoạt"}
                          className={`inline-flex h-6 w-11 items-center rounded-full border-2 p-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30 ${
                            u.active
                              ? "justify-end border-emerald-600 bg-emerald-600 hover:border-emerald-700 hover:bg-emerald-700"
                              : "justify-start border-red-600 bg-red-600 hover:border-red-700 hover:bg-red-700"
                          } ${isSelf && u.active ? "cursor-not-allowed opacity-75" : "cursor-pointer"}`}
                        >
                          <span
                            className={`flex h-4 w-4 items-center justify-center rounded-full bg-white ${
                              u.active ? "text-emerald-600" : "text-red-600"
                            }`}
                          >
                            {u.active ? <Check className="h-3 w-3 stroke-[3]" /> : <X className="h-3 w-3 stroke-[3]" />}
                          </span>
                          <span className="sr-only">{u.active ? "Active" : "Đóng"}</span>
                        </button>
                      </td>

                      {/* Thao tác tài khoản */}
                      <td className="px-5 py-3.5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => openEditModal(u)}
                            title="Chỉnh sửa thông tin"
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-950/30 transition-colors"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>

                          <button
                            onClick={() => openResetPasswordModal(u)}
                            title="Đặt lại mật khẩu"
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 transition-colors"
                          >
                            <KeyRound className="h-4 w-4" />
                          </button>

                          {!isSelf && (
                            <button
                              onClick={() => openDeleteModal(u)}
                              title="Xóa nhân sự (Soft delete)"
                              className="rounded-lg p-1.5 text-red-600 transition-colors hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/30"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <TablePagination page={currentPage} total={filteredUsers.length} pageSize={pageSize} disabled={isRefreshing}
          onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} />
      </div>

      {/* ═══════════════════════════════════════════════════════════════════════════
          MODAL: THÊM / CHỈNH SỬA NHÂN VIÊN
      ════════════════════════════════════════════════════════════════════════════ */}
      {isModalOpen && (
        <EmployeeAccountModal
          key={editingUser?.id ?? "create"}
          employee={editingUser ?? undefined}
          users={users}
          departments={departments}
          positions={positions}
          onClose={() => setIsModalOpen(false)}
          onSaved={reloadData}
        />
      )}

      {/* ═══════════════════════════════════════════════════════════════════════════
          MODAL: ĐẶT LẠI MẬT KHẨU (RESET PASSWORD)
      ════════════════════════════════════════════════════════════════════════════ */}
      {isResetModalOpen && userForReset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="relative w-full max-w-md bg-white dark:bg-zinc-900 rounded-lg shadow-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-850/50">
              <div className="flex items-center gap-3">
                <div className="text-zinc-500 dark:text-zinc-400">
                  <KeyRound className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                    Đặt Lại Mật Khẩu
                  </h3>
                  <p className="text-xs text-zinc-500">Cấp lại mật khẩu mới cho nhân viên</p>
                </div>
              </div>
              <button
                onClick={() => setIsResetModalOpen(false)}
                className="rounded-lg p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleResetPassword} className="p-6 space-y-4">
              <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-850 border border-zinc-200 dark:border-zinc-800 text-xs space-y-1">
                <div className="font-bold text-zinc-900 dark:text-white flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-zinc-400" />
                  {userForReset.name}
                </div>
                <div className="text-zinc-500">{userForReset.email}</div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                    Mật Khẩu Mới <span className="text-rose-500">*</span>
                  </label>
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-850 pl-3.5 pr-10 py-2 text-sm text-zinc-900 dark:text-white focus:border-brand-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-2.5 text-zinc-400 hover:text-zinc-600"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-zinc-500">Mật khẩu có tối thiểu 6 ký tự.</p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsResetModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  disabled={isResetting}
                  className={erpButtonClass("secondary", "sm")}
                >
                  {isResetting && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                  <span>Xác Nhận Đổi</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════════
          MODAL: XÁC NHẬN XÓA MỀM NHÂN VIÊN (SOFT DELETE)
      ════════════════════════════════════════════════════════════════════════════ */}
      {isDeleteModalOpen && userToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="relative w-full max-w-md bg-white dark:bg-zinc-900 rounded-lg shadow-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="text-red-600 dark:text-red-400">
                  <AlertTriangle className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                    Xác Nhận Xóa Nhân Viên?
                  </h3>
                  <p className="text-xs text-zinc-500">Thao tác này thực hiện xóa mềm (Soft Delete)</p>
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-rose-50/50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900 text-xs text-rose-800 dark:text-rose-300 space-y-1.5">
                <p className="font-bold">
                  Bạn có chắc muốn xóa tài khoản: {userToDelete.name} ({userToDelete.email})?
                </p>
                <p className="text-[11px] text-rose-700 dark:text-rose-400 leading-relaxed">
                  Tài khoản sẽ bị vô hiệu hóa quyền đăng nhập, nhưng toàn bộ lịch sử công việc, hợp đồng, tác vụ và nhật ký can thiệp vẫn được lưu giữ an toàn để phục vụ đối soát.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsDeleteModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  onClick={handleDeleteUser}
                  disabled={isDeleting}
                  className={erpButtonClass("danger", "sm")}
                >
                  {isDeleting && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                  <span>Xác Nhận Xóa</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
