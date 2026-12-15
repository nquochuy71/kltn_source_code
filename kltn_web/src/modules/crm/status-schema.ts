import { z } from "zod";
import { ServiceStatus } from "@prisma/client";

const customerStatusTransitions: Record<ServiceStatus, readonly ServiceStatus[]> = {
  LEAD: ["REVIEWING", "ACTIVE", "CHURNED", "DISSOLVED"],
  REVIEWING: ["LEAD", "ACTIVE", "CHURNED", "DISSOLVED"],
  ACTIVE: ["PAUSED", "CHURNED", "DISSOLVED"],
  PAUSED: ["ACTIVE", "PAUSED", "CHURNED", "DISSOLVED"],
  CHURNED: ["ACTIVE", "DISSOLVED"],
  DISSOLVED: [],
};

export function canTransitionCustomerStatus(from: ServiceStatus, to: ServiceStatus) {
  return customerStatusTransitions[from].includes(to);
}

export function customerStatusTransitionError(from: ServiceStatus, to: ServiceStatus) {
  if (from === "ACTIVE" && (to === "LEAD" || to === "REVIEWING")) {
    return "Khách hàng đang hoạt động không thể chuyển về Mới tiếp nhận hoặc Đang rà soát hồ sơ. Hãy cập nhật thông tin hoặc đánh dấu Cần rà soát.";
  }
  return "Không thể chuyển trạng thái từ hồ sơ hiện tại.";
}

export const handoverLabels = {
  token: "Thiết bị chữ ký số",
  access: "Tài khoản và quyền truy cập",
  records: "Sổ sách và chứng từ",
  debt: "Đối soát công nợ",
};
const handoverState = z.enum(["DONE", "PENDING", "NA"]);

export const customerStatusSchema = z.object({
  status: z.enum(ServiceStatus),
  effectiveDate: z.iso.date(),
  pausedUntil: z.iso.date().optional(),
  pauseReminderAt: z.iso.date().optional(),
  reasonCategory: z.string().trim().max(100).optional(),
  reasonDetail: z.string().trim().max(4000).optional().default(""),
  dissolutionRef: z.string().trim().max(200).optional(),
  handoverChecklist: z.object({ token: handoverState, access: handoverState, records: handoverState, debt: handoverState }).optional(),
  contractIds: z.array(z.string().min(1)).max(100).default([]),
  contractReason: z.string().trim().max(4000).optional(),
  attachmentIds: z.array(z.string().min(1)).max(10).default([]),
}).superRefine((data, ctx) => {
  const add = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
  if (data.status === "PAUSED") {
    if (!data.pausedUntil || data.pausedUntil <= data.effectiveDate) add("pausedUntil", "Ngày hết hạn phải sau ngày bắt đầu.");
    if (!data.pauseReminderAt || !data.pausedUntil || data.pauseReminderAt < data.effectiveDate || data.pauseReminderAt > data.pausedUntil) {
      add("pauseReminderAt", "Ngày nhắc phải nằm trong thời gian tạm ngưng.");
    }
  }
  if ((data.status === "PAUSED" || data.status === "CHURNED") && !data.reasonCategory) add("reasonCategory", "Chọn nhóm lý do.");
  if (data.status === "CHURNED" && !data.handoverChecklist) add("handoverChecklist", "Ghi trạng thái từng mục bàn giao.");
  if (data.status === "DISSOLVED" && !data.dissolutionRef) add("dissolutionRef", "Nhập số quyết định hoặc thông báo đóng mã số thuế.");
  if (data.contractIds.length && !data.contractReason) add("contractReason", "Nhập lý do thanh lý hợp đồng.");
});
export type CustomerStatusInput = z.output<typeof customerStatusSchema>;

export function customerToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export function describeCustomerStatusChange(input: {
  status: ServiceStatus;
  reasonDetail?: string;
  reasonCategory?: string;
  dissolutionRef?: string;
}) {
  const detail = input.reasonDetail?.trim();
  if (detail) return detail;

  switch (input.status) {
    case "ACTIVE": return "Kích hoạt dịch vụ khách hàng";
    case "PAUSED": return `Tạm ngưng dịch vụ theo nhóm lý do: ${input.reasonCategory}`;
    case "CHURNED": return `Ngưng cung cấp dịch vụ theo nhóm lý do: ${input.reasonCategory}`;
    case "DISSOLVED": return `Giải thể doanh nghiệp theo quyết định/thông báo ${input.dissolutionRef}`;
    default: return "Cập nhật trạng thái khách hàng";
  }
}
