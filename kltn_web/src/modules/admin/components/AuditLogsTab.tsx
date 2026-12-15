"use client";

import Link from "next/link";
import { History, Search } from "lucide-react";
import { Pagination } from "@/components/common/Pagination";
import { DateField } from "@/components/ui/date-field";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { auditModules } from "@/lib/audit-catalog";
import type { AuditPageData } from "@/modules/admin/audit-log-query";

const control = "h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100";
const kindLabel = { SECURITY: "Bảo mật", BUSINESS: "Nghiệp vụ", TELEMETRY: "Telemetry" };
const severityLabel = { INFO: "Thông tin", WARN: "Cảnh báo", CRITICAL: "Nghiêm trọng" };
const dateTime = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" });
const entityLabel: Record<string, string> = {
  User: "Tài khoản", Customer: "Khách hàng", Contract: "Hợp đồng", Lead: "Cơ hội",
  Task: "Công việc", Department: "Phòng ban", Position: "Chức vụ",
  CompanyProfile: "Hồ sơ công ty", SystemSetting: "Cấu hình hệ thống",
};
function actorLabel(log: AuditPageData["logs"][number]) {
  if (log.user) return log.user.name;
  if (log.action === "finance.transfer.received" || log.action === "finance.transfer.autoRecorded") {
    return "Hệ thống / Webhook SePay";
  }
  return "Không xác định";
}

const fieldLabel: Record<string, string> = {
  channel: "Kênh", reason: "Mã lý do", approvalReason: "Lý do duyệt thay", count: "Số bản ghi", ids: "ID mẫu",
  changedFields: "Trường thay đổi", hiddenCount: "Mục ẩn", roleConfigCount: "Cấu hình vai trò",
  userConfigCount: "Cấu hình cá nhân", name: "Tên", code: "Mã", source: "Nguồn",
  status: "Trạng thái", assigneeId: "ID người phụ trách", previousAssigneeId: "ID người phụ trách cũ",
  vatPercent: "VAT (%)", previousVatPercent: "VAT cũ (%)", discountPercent: "Chiết khấu (%)",
  previousDiscountPercent: "Chiết khấu cũ (%)", itemsCount: "Số dòng dịch vụ",
  previousItemsCount: "Số dòng dịch vụ cũ", subtotal: "Tạm tính (đồng)", grandTotal: "Tổng tiền (đồng)",
  paymentTermsChanged: "Điều khoản thanh toán thay đổi", quoteNumber: "Số báo giá", qrEmbedded: "Đã chèn mã QR",
  totalRows: "Tổng số dòng", okCount: "Dòng thành công", createdCount: "Tạo mới", updatedCount: "Số bản ghi cập nhật",
  failedCount: "Dòng lỗi", successCount: "Giao dịch đã ghi nhận", failureCount: "Giao dịch bỏ qua hoặc lỗi",
  bankName: "Ngân hàng", accountType: "Loại tài khoản", accountNumberMasked: "Số tài khoản đã che",
  active: "Đang hoạt động", isDefault: "Tài khoản mặc định",
  title: "Tiêu đề", customerId: "ID khách hàng", categoryId: "ID danh mục", stageId: "ID giai đoạn",
  templateId: "ID đầu việc chuẩn", parentTaskId: "ID công việc cha", period: "Kỳ", lockedAt: "Thời điểm khóa",
  previousStatus: "Trạng thái trước", deliverablesCount: "Số sản phẩm đã nộp", affectedCount: "Số công việc bị tác động",
  taskSample: "Mẫu công việc (ID · kỳ · tiêu đề)", taskIds: "ID công việc mẫu", createdTaskIds: "ID công việc đã tạo",
  created: "Số công việc đã sinh", subtasksCount: "Số bước con mỗi công việc", childrenChanged: "Có cập nhật bước con",
  dueAt: "Hạn chót", managerId: "ID quản lý", executorId: "ID người thực hiện",
  assigneeIds: "ID người phụ trách", enabled: "Đang áp dụng", isGate: "Là cửa khóa", enforcePrevGate: "Áp dụng cửa khóa trước",
  order: "Thứ tự", targetEntity: "Đối tượng áp dụng", fieldKey: "Mã trường", fieldLabel: "Nhãn trường",
  fieldType: "Kiểu dữ liệu", domain: "Miền dữ liệu", requestId: "ID yêu cầu AI", tool: "Công cụ AI", outcome: "Kết quả",
  transition: "Chuyển trạng thái", revokedMobileSessions: "Phiên mobile đã thu hồi",
};

export function AuditLogsTab({ data, kinds }: { data: AuditPageData; kinds: Record<string, string> }) {
  const { filters, users, logs, total } = data;
  const { page, pageSize } = filters;

  return (
    <div className="space-y-4">
      <form key={JSON.stringify(filters)} action="/admin" method="get" className="rounded-xl border border-zinc-200 bg-white p-4">
        <input type="hidden" name="tab" value="audit" />
        <input type="hidden" name="pageSize" value={pageSize} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-sm font-medium text-zinc-700">
            <span>Từ khóa</span>
            <input name="q" defaultValue={filters.q} maxLength={120} className={control} placeholder="Mã hành động hoặc đối tượng" />
          </label>
          <label className="space-y-1 text-sm font-medium text-zinc-700">
            <span>Loại sự kiện</span>
            <select name="kind" defaultValue={filters.kind} className={control}>
              {Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-sm font-medium text-zinc-700">
            <span>Phân hệ</span>
            <select name="module" defaultValue={filters.module} className={control}>
              <option value="ALL">Tất cả phân hệ</option>
              {Object.entries(auditModules).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-sm font-medium text-zinc-700">
            <span>Người thực hiện</span>
            <select name="userId" defaultValue={filters.userId} className={control}>
              <option value="">Tất cả tài khoản</option>
              <option value="__NO_ACTOR__">Không xác định</option>
              {users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
            </select>
          </label>
          <div className="space-y-1 text-sm font-medium text-zinc-700">
            <label htmlFor="audit-from">Từ ngày</label>
            <DateField id="audit-from" name="from" defaultValue={filters.from} max={filters.to || undefined} />
          </div>
          <div className="space-y-1 text-sm font-medium text-zinc-700">
            <label htmlFor="audit-to">Đến ngày</label>
            <DateField id="audit-to" name="to" defaultValue={filters.to} min={filters.from || undefined} />
          </div>
          <div className="flex items-end gap-2 sm:col-span-2">
            <button type="submit" className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600">
              <Search size={16} /> Lọc
            </button>
            <Link href="/admin?tab=audit" className="inline-flex h-10 items-center rounded-lg px-3 text-sm text-zinc-600 hover:bg-zinc-100">Đặt lại</Link>
          </div>
        </div>
      </form>
      <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
        {logs.length === 0 ? (
          <div className="grid justify-items-center gap-2 p-10 text-sm text-zinc-600">
            <History size={24} className="text-brand-500" /> Không tìm thấy nhật ký phù hợp.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-600">
                <tr>{["Thời gian", "Sự kiện", "Người thực hiện", "Đối tượng", "Mức độ", ""].map((heading, index) => <th key={index} scope="col" className="px-4 py-3">{heading || <span className="sr-only">Thao tác</span>}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-brand-50/50">
                    <td className="whitespace-nowrap px-4 py-3 tabular-nums">{dateTime.format(new Date(log.createdAt))}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-zinc-900">{log.actionLabel}</div>
                      {log.summary !== log.actionLabel && <div className="mt-1 text-xs text-zinc-600">{log.summary}</div>}
                      <div className="mt-1 text-xs text-zinc-500">{auditModules[log.module]} · {kindLabel[log.kind]}</div>
                    </td>
                    <td className="px-4 py-3">{actorLabel(log)}</td>
                    <td className="px-4 py-3">
                      <div>{entityLabel[log.entityType] ?? log.entityType}</div>
                      {log.entityId && <div title={log.entityId} className="max-w-28 truncate font-mono text-xs text-zinc-500">{log.entityId}</div>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span className={log.severity === "CRITICAL" ? "font-semibold text-red-700" : log.severity === "WARN" ? "font-semibold text-amber-700" : "text-zinc-600"}>
                        {severityLabel[log.severity]}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Sheet>
                        <SheetTrigger className="whitespace-nowrap rounded-md px-2 py-1 text-sm font-medium text-brand-700 hover:bg-brand-100">Chi tiết</SheetTrigger>
                        <SheetContent aria-describedby={undefined} className="overflow-y-auto">
                          <div className="space-y-5 p-6">
                            <SheetTitle className="pr-10 text-lg">{log.summary}</SheetTitle>
                            <dl className="grid gap-4 rounded-lg border border-zinc-200 p-4 sm:grid-cols-2">
                              {Object.entries({
                                "Thời gian": dateTime.format(new Date(log.createdAt)),
                                "Loại": kindLabel[log.kind], "Phân hệ": auditModules[log.module],
                                "Mức độ": severityLabel[log.severity], "Người thực hiện": actorLabel(log),
                                "ID người thực hiện": log.userId, "Đối tượng": entityLabel[log.entityType] ?? log.entityType,
                                "ID đối tượng": log.entityId, "Địa chỉ IP": log.ipAddress, "Mã hành động": log.action,
                              }).map(([label, value]) => (
                                <div key={label}>
                                  <dt className="text-xs text-zinc-500">{label}</dt>
                                  <dd className="mt-1 break-all text-sm font-medium">{value ?? "—"}</dd>
                                </div>
                              ))}
                            </dl>
                            {Object.keys(log.metadata).length > 0 && (
                              <dl className="space-y-3 rounded-lg border border-zinc-200 p-4">
                                {Object.entries(log.metadata).map(([key, value]) => (
                                  <div key={key}>
                                    <dt className="text-xs text-zinc-500">{fieldLabel[key] ?? key}</dt>
                                    <dd className="mt-1 break-all text-sm">{Array.isArray(value) ? value.join(", ") : typeof value === "boolean" ? (value ? "Có" : "Không") : String(value ?? "—")}</dd>
                                  </div>
                                ))}
                              </dl>
                            )}
                          </div>
                        </SheetContent>
                      </Sheet>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={page} total={total} size={pageSize} pageSizeKey="pageSize" />
      </section>
    </div>
  );
}
