import { z } from "zod";
import { nullableString, dateOrNull } from "@/lib/zod";

export const TASK_STATUS_LIST = [
  "TODO",
  "IN_PROGRESS",
  "WAITING_DOCS",
  "STUCK",
  "REVIEW",
  "DONE",
  "SUBMITTED",
] as const;

export const taskCreateSchema = z.object({
  title: z.string().trim().min(1, "Tiêu đề không được để trống"),
  type: nullableString,
  period: nullableString,
  customerId: nullableString,
  managerId: nullableString,
  assigneeId: nullableString,
  executorId: nullableString,
  dueAt: dateOrNull,
  note: nullableString,
  catalogItemIds: z
    .preprocess((v) => (v == null ? [] : Array.isArray(v) ? v : [v]), z.array(z.string()))
    .optional()
    .default([]),
});
export type TaskCreateInput = z.infer<typeof taskCreateSchema>;

export const taskUpdateSchema = z.object({
  title: z.string().trim().min(1, "Tiêu đề không được để trống"),
  type: nullableString,
  period: nullableString,
  customerId: nullableString,
  managerId: nullableString,
  assigneeId: nullableString,
  executorId: nullableString,
  dueAt: dateOrNull,
  note: nullableString,
});
export type TaskUpdateInput = z.infer<typeof taskUpdateSchema>;

export const taskStatusUpdateSchema = z.object({
  status: z.enum(TASK_STATUS_LIST),
  note: nullableString,
});
export type TaskStatusUpdateInput = z.infer<typeof taskStatusUpdateSchema>;

export const bulkAssignTasksSchema = z.object({
  taskIds: z.array(z.string().min(1)).min(1, "Vui lòng chọn ít nhất một công việc"),
  assigneeId: z.string().min(1, "Vui lòng chọn người phụ trách"),
});
export type BulkAssignTasksInput = z.infer<typeof bulkAssignTasksSchema>;

export const bulkUpdateDueAtSchema = z.object({
  taskIds: z.array(z.string().min(1)).min(1, "Vui lòng chọn ít nhất một công việc"),
  dueAt: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.union([z.string(), z.date()])
  ).refine((v) => {
    const d = v instanceof Date ? v : new Date(v as string);
    return !isNaN(d.getTime());
  }, "Ngày hạn chót không hợp lệ"),
});
export type BulkUpdateDueAtInput = z.infer<typeof bulkUpdateDueAtSchema>;

export const addChecklistItemSchema = z.object({
  taskId: z.string().min(1, "Thiếu mã công việc"),
  title: z.string().trim().min(1, "Nội dung mục không được để trống"),
  isRequired: z.boolean().optional().default(true),
});
export type AddChecklistItemInput = z.infer<typeof addChecklistItemSchema>;

export const adHocTaskStepsSchema = z.array(z.object({
  title: z.string().trim().min(1).max(300),
  requiresReview: z.boolean().default(false),
  isGate: z.boolean().default(false),
})).max(40);
export type AdHocTaskStep = z.infer<typeof adHocTaskStepsSchema>[number];

export const createAdHocTaskSchema = z.object({
  title: z.string().trim().min(1, "Tiêu đề công việc không được để trống"),
  customerId: nullableString.optional(),
  dueAt: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.union([z.string(), z.date()]).nullable().optional()
  ),
  isSelfAssigned: z.boolean().default(true),
  assigneeIds: z.array(z.string().trim().min(1)).default([]),
  note: nullableString.optional(),
  checklistRaw: z.string().optional().default(""),
  subtasksRaw: z.string().max(12000).optional().default(""),
  steps: adHocTaskStepsSchema.optional(),
});
export type CreateAdHocTaskInput = z.input<typeof createAdHocTaskSchema>;
export const taskInstructionFilesSchema = z.array(z.file());
