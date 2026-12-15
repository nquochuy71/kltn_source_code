"use client";

import React, { useState, useEffect } from "react";
import { Users, Search, UserPlus, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { getEmployeeProfilesAction, getHrOptionsAction, type EmployeeProfileRecord } from "@/modules/hr/actions";
import { erpButtonClass } from "@/components/ui/erp-button";
import { ConfigurationStatusBadge } from "@/components/common/StatusBadge";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { TablePagination } from "@/components/ui/table-pagination";
import { EmployeeAccountModal } from "@/modules/hr/components/EmployeeAccountModal";
import { getEmployeeCreationOptionsAction } from "@/modules/admin/user-actions";

export type EmployeeListItem = EmployeeProfileRecord;
type EmployeeCreationOptions = Extract<Awaited<ReturnType<typeof getEmployeeCreationOptionsAction>>, { success: true }>["data"];

export default function EmployeeHrPage() {
  const router = useRouter();
  const [employees, setEmployees] = useState<EmployeeListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [deptFilter, setDeptFilter] = useState("");
  const [contractFilter, setContractFilter] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [isLoadingCreate, setIsLoadingCreate] = useState(false);
  const [creationOptions, setCreationOptions] = useState<EmployeeCreationOptions | null>(null);

  const [options, setOptions] = useState<{
    departments: { id: string; name: string }[];
    positions: { id: string; name: string; departmentId: string }[];
    leaveApprovers: { id: string; name: string }[];
  }>({ departments: [], positions: [], leaveApprovers: [] });

  const fetchAllData = async () => {
    setIsLoading(true);
    try {
      const [empRes, optRes] = await Promise.all([
        getEmployeeProfilesAction(),
        getHrOptionsAction(),
      ]);

      if (empRes.success) {
        setEmployees((empRes.data as EmployeeListItem[]) || []);
      } else {
        toast.error(empRes.error || "Không thể tải danh sách nhân viên");
      }

      if (optRes.success) {
        setOptions(optRes.data);
      }
    } catch (error) {
      console.error(error);
      toast.error("Lỗi kết nối máy chủ");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let isMounted = true;
    (async () => {
      if (isMounted) {
        await fetchAllData();
      }
    })();
    return () => {
      isMounted = false;
    };
  }, []);

  const openCreateModal = async () => {
    if (isLoadingCreate) return;
    setIsLoadingCreate(true);
    try {
      const result = await getEmployeeCreationOptionsAction();
      if (result.success) setCreationOptions(result.data);
      else toast.error(result.error);
    } catch {
      toast.error("Không thể tải biểu mẫu thêm nhân viên. Vui lòng thử lại.");
    } finally {
      setIsLoadingCreate(false);
    }
  };

  // Filter employees
  const filteredEmployees = employees.filter((emp) => {
    const matchSearch =
      emp.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      emp.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (emp.profile?.code && emp.profile.code.toLowerCase().includes(searchTerm.toLowerCase()));

    const matchDept = !deptFilter || emp.departmentId === deptFilter;
    const matchContract = !contractFilter || emp.profile?.contractType === contractFilter;

    return matchSearch && matchDept && matchContract;
  });

  const totalPages = Math.max(1, Math.ceil(filteredEmployees.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const visibleEmployees = filteredEmployees.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={openCreateModal}
            disabled={isLoadingCreate}
            aria-busy={isLoadingCreate}
            className={erpButtonClass("primary", "md")}
          >
            {isLoadingCreate ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
            <span>{isLoadingCreate ? "Đang tải biểu mẫu…" : "Thêm Nhân Viên"}</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
            <input
              type="text"
              placeholder="Tìm kiếm theo Tên, Email hoặc Mã nhân viên DHP (NV170001)..."
              value={searchTerm}
              onChange={(e) => { setSearchTerm(e.target.value); setPage(1); }}
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 pl-9 pr-4 py-2 text-sm text-zinc-900 dark:text-white focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={deptFilter}
              onChange={(e) => { setDeptFilter(e.target.value); setPage(1); }}
              className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-white focus:border-brand-500 focus:outline-none"
            >
              <option value="">-- Tất cả Phòng Ban --</option>
              {options.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>

            <select
              value={contractFilter}
              onChange={(e) => { setContractFilter(e.target.value); setPage(1); }}
              className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-white focus:border-brand-500 focus:outline-none"
            >
              <option value="">-- Tất cả Trạng Thái Làm Việc --</option>
              <option value="Chính thức">Chính thức</option>
              <option value="Thử việc">Thử việc</option>
              <option value="Cộng tác viên">Cộng tác viên</option>
              <option value="Học việc / Thực tập">Học việc / Thực tập</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main Employee Table */}
      <div aria-busy={isLoading} className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="overflow-x-auto rounded-lg border border-zinc-100 dark:border-zinc-900">
          <table className="w-full text-left text-sm text-zinc-800 dark:text-zinc-200">
            <thead className="border-b border-zinc-100 bg-zinc-50/80 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-400">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">Nhân viên</th>
                <th scope="col" className="px-3 py-2 font-semibold">Khối / Phòng ban</th>
                <th scope="col" className="px-3 py-2 font-semibold">Vị trí</th>
                <th scope="col" className="px-3 py-2 font-semibold">Trạng thái làm việc</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
              {isLoading ? (
                <tr>
                  <td colSpan={4} className="px-6 py-12 text-center text-zinc-400">
                    Đang tải dữ liệu hồ sơ nhân sự DHP...
                  </td>
                </tr>
              ) : filteredEmployees.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-6 py-12 text-center text-zinc-400">
                    Không tìm thấy nhân viên nào phù hợp.
                  </td>
                </tr>
              ) : (
                visibleEmployees.map((emp) => (
                  <tr key={emp.id} onClick={event => {
                    if (!(event.target as Element).closest("a, button") && !event.ctrlKey && !event.metaKey && !event.shiftKey) router.push(`/hr/nhan-vien/${encodeURIComponent(emp.id)}`);
                  }} className="cursor-pointer transition-colors hover:bg-zinc-50/60 focus-within:bg-zinc-50/60 dark:hover:bg-zinc-900/40 dark:focus-within:bg-zinc-900/40">
                    {/* Column 1: Employee info */}
                    <td className="px-3 py-2.5">
                      <Link href={`/hr/nhan-vien/${encodeURIComponent(emp.id)}`} className="group flex items-center gap-2 text-left focus-visible:outline-brand-500">
                            <UserAvatar name={emp.name} avatarUrl={emp.avatarUrl} className="h-7 w-7 bg-brand-50 text-xs" imageSizes="28px" />
                            <div>
                              <div className="flex flex-wrap items-center gap-x-2 font-medium transition-colors group-hover:text-brand-600 dark:group-hover:text-brand-400">
                                <span className="group-hover:underline">{emp.name}</span>
                                <span className="font-mono text-xs font-normal text-zinc-500">
                                  {emp.profile?.code || `NV-${emp.id.slice(-6).toUpperCase()}`}
                                </span>
                              </div>
                              <div className="text-xs text-zinc-500">{emp.email}</div>
                            </div>
                      </Link>
                    </td>

                    {/* Column 2: Department */}
                    <td className="px-3 py-2.5">
                      {emp.department}
                    </td>

                    {/* Column 3: Position */}
                    <td className="px-3 py-2.5">
                      {emp.position}
                    </td>

                    {/* Column 4: Contract Type */}
                    <td className="px-3 py-2.5">
                      <ConfigurationStatusBadge
                        configured={Boolean(emp.profile?.contractType)}
                        configuredLabel={emp.profile?.contractType || "Đã thiết lập"}
                      />
                    </td>

                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <TablePagination page={currentPage} total={filteredEmployees.length} pageSize={pageSize} disabled={isLoading}
          onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} className="mt-3 px-0" />
      </div>

      {creationOptions && (
        <EmployeeAccountModal
          {...creationOptions}
          onClose={() => setCreationOptions(null)}
          onSaved={async () => { setPage(1); await fetchAllData(); }}
        />
      )}
    </div>
  );
}
