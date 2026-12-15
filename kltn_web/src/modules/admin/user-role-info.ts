import type { Role } from "@prisma/client";

export const ROLE_INFO: Record<Role, { label: string; badgeClass: string; desc: string }> = {
  CEO: {
    label: "Ban Giám Đốc (CEO)",
    badgeClass: "border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
    desc: "Toàn quyền quản trị, xem tất cả dữ liệu & phê duyệt cấp cao",
  },
  MANAGER: {
    label: "Trưởng Bộ Phận",
    badgeClass: "border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
    desc: "Quản lý công việc phòng ban, phân công nhân sự & theo dõi tiến độ",
  },
  ACCOUNTANT: {
    label: "Kế Toán Dịch Vụ",
    badgeClass: "border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
    desc: "Xử lý hồ sơ thuế, dịch vụ kế toán cho khách hàng, nhiệm vụ định kỳ",
  },
  SALES: {
    label: "Kinh Doanh (Sales)",
    badgeClass: "border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
    desc: "Chăm sóc khách hàng tiềm năng (Leads), hợp đồng, báo giá & doanh số",
  },
  FINANCE: {
    label: "Kế Toán Nội Bộ",
    badgeClass: "border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
    desc: "Quản lý thu chi doanh nghiệp, công nợ, dòng tiền & báo cáo tài chính",
  },
  HR: {
    label: "Nhân Sự (HR)",
    badgeClass: "border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
    desc: "Quản lý hồ sơ nhân sự, chấm công, nghỉ phép và cơ cấu tổ chức",
  },
};
