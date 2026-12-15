import "server-only";
import * as XLSX from "xlsx";
import { ADHOC_LABELS, SOURCE_LABELS, STATUS_LABELS } from "./kpi-calculator";
import { RADAR_LABELS } from "./omission-detector";
import type { ManagerDashboard } from "./service";

type Cell = string | number | null;

export function exportManagerDashboard(data: ManagerDashboard) {
  const book = XLSX.utils.book_new();
  const add = (name: string, rows: Cell[][]) => {
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet["!cols"] = rows[0].map((cell, index) => ({
      wch: Math.min(75, Math.max(14, String(cell ?? "").length + 2, ...rows.slice(1, 60).map(row => String(row[index] ?? "").length + 1))),
    }));
    XLSX.utils.book_append_sheet(book, sheet, name);
  };
  const { kpis: k, filters } = data;
  add("Tổng quan", [
    ["Hạng mục", "Giá trị"],
    ["Thời điểm truy vấn", data.now],
    ["Kỳ / Hạn", filters.mode === "month" ? filters.period : filters.mode === "open" ? "Kỳ đang mở" : [filters.from, filters.to].join(" – ")],
    ["Nguồn", filters.source ? SOURCE_LABELS[filters.source] : "Tất cả"],
    ["Nhóm giao tay", filters.adhoc ? ADHOC_LABELS[filters.adhoc] : null],
    ["Nhân sự", data.options.people.find(person => person.id === filters.workerId)?.name ?? null],
    ["Khách hàng", data.options.customers.find(customer => customer.id === filters.customerId)?.name ?? null],
    ["Danh mục", filters.categoryId === "adhoc" ? SOURCE_LABELS.adhoc : data.options.categories.find(category => category.id === filters.categoryId)?.name ?? null],
    ["Phòng ban", data.options.departments.find(department => department.id === filters.departmentId)?.name ?? null],
    ["Tìm kiếm", filters.q ?? null],
    ["Góc nhìn", filters.perspective === "worker" ? "Người thực hiện" : "Người phụ trách / duyệt"],
    ["Tổng Job", data.jobs.total], ["Job SOP", data.jobs.sop], ["Job giao tay", data.jobs.adhoc], ["Tổng đầu việc", k.total],
    ...Object.entries(k.buckets).map(([key, value]): Cell[] => [STATUS_LABELS[key as keyof typeof STATUS_LABELS], value]),
    ["Hoàn thành (%)", k.completion], ["Hoàn thành theo giờ định mức (%)", k.weighted], ["OTD vận hành (%)", k.otd],
    ["Sớm hạn", k.deadlines.early], ["Đúng hạn", k.deadlines.onTime], ["Hoàn thành trễ", k.deadlines.late], ["Đang quá hạn", k.deadlines.overdue],
    ["Giờ trễ đang mở", k.activeOverdue], ["Giờ hoàn thành trễ", k.completedLate],
    ["Giờ chờ chứng từ", k.waitHours], ["Giờ chờ trùng khoảng trễ", k.waitDuringLate],
    ["Giờ định mức SOP đã hoàn thành", k.earned], ["Giờ task ghi nhận", k.recorded], ["Giờ timer tạm tính", k.running],
    ["Việc có dấu vết timer", k.timer], ["Việc bị ép trần", k.capped], ["Việc thiếu dấu vết timer", k.missingTimer],
    ["Chênh lệch giờ trên tập có thể đối chiếu", k.variance],
    ...(data.canViewAttendance ? [["Giờ chấm công", data.attendance], ["Hiệu suất quỹ giờ (%)", data.utilization]] : []),
    ["FPY (%)", k.fpy], ["Việc QC đã có quyết định", k.qcDecided], ["Lượt trả lại", k.rework],
    ["Vướng mắc từ 4 giờ", k.stuckOverFourHours], ["Mục Radar ngoài đợt giao", data.radar.filter(item => item.group !== "batch").length],
  ]);
  add("KPI Nhân sự", [[
    "Nhân sự", "Mã NV", "Phòng ban", "Vai trò", "Tổng việc", "SOP", "Giao tay", ...Object.values(STATUS_LABELS),
    "Hoàn thành (%)", "Hoàn thành theo định mức (%)", "Sớm hạn", "Đúng hạn", "Hoàn thành trễ", "Đang quá hạn",
    "OTD vận hành (%)", "OTD cá nhân (%)", "Giờ trễ đang mở", "Giờ hoàn thành trễ", "Giờ chờ CT", "Giờ chờ trùng khoảng trễ",
    "Giờ định mức đã xong", "Giờ task ghi nhận", "Giờ timer tạm tính", "Có dấu vết timer", "Ép trần", "Thiếu dấu vết timer",
    ...(data.canViewAttendance ? ["Giờ chấm công", "Hiệu suất quỹ giờ (%)"] : []),
    "Khách hàng có việc đang mở", "Giờ định mức còn tồn", "Việc mở chưa có định mức", "Giờ theo lịch còn lại", "Mức tải",
    "QC có quyết định", "Lượt trả lại", "FPY (%)", "Điểm KPI (/100)",
  ], ...data.staffRows.map(row => [
    row.name, row.code, row.department, row.role, row.total, row.sources.sop, row.sources.adhoc, ...Object.values(row.buckets),
    row.completion, row.weighted, row.deadlines.early, row.deadlines.onTime, row.deadlines.late, row.deadlines.overdue,
    row.otd, row.workerOtd, row.activeOverdue, row.completedLate, row.waitHours, row.waitDuringLate,
    row.earned, row.recorded, row.running, row.timer, row.capped, row.missingTimer,
    ...(data.canViewAttendance ? [row.attendance, row.utilization] : []),
    row.activeCustomers, row.remaining, row.unestimatedOpen, row.remainingCapacity, row.workload,
    row.qcDecided, row.rework, row.fpy, filters.perspective === "worker" ? row.score : null,
  ])]);
  add("Danh sách Bỏ sót", [["Nhóm", "Hạng mục", "Chi tiết", "Mức ưu tiên", "Tham chiếu"], ...data.radar.map(item => [
    RADAR_LABELS[item.group], item.title, item.detail, item.urgent ? "Ưu tiên" : null,
    item.taskId ? "/tasks/" + item.taskId : item.customerId ? "/customers/" + item.customerId : null,
  ])]);
  add("Rủi ro Khách hàng", [["Khách hàng", "Đang quá hạn", "Hoàn thành trễ", "Giờ trễ đang mở", "Ngày chờ chứng từ", "Lượt trả lại", "Thực tế / định mức (%)"],
    ...data.customerRisk.map(row => [row.name, row.deadlines.overdue, row.deadlines.late, row.activeOverdue, row.waitHours / 24, row.rework, row.actualToStandard]),
  ]);
  return new Uint8Array(XLSX.write(book, { type: "buffer", bookType: "xlsx", compression: true }));
}
