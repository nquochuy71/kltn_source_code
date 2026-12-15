"use server";

import { revalidatePath } from "next/cache";
import { getActor } from "@/lib/actor";
import { AppError } from "@/lib/errors";
import { z } from "zod";
import { approveLeaveOnBehalf, changeLeaveRequest, getLeaveContext, createMyLeaveRequest, decideLeaveRequest, getLeaveApprovalRequests, getMyLeaveRequests, getLeaveRequestDetail, previewMyLeaveRequest, requireActiveLeaveActor, type ApproveLeaveOnBehalfInput, type PreviewLeaveRequestInput, type CreateLeaveRequestInput, type ChangeLeaveRequestInput } from "./leave-service";
export type { CreateLeaveRequestInput, LeaveRequestListItem } from "./leave-service";

function actionError(error: unknown, fallback: string) {
  return { success: false as const,
    error: error instanceof AppError ? error.userMessage : error instanceof z.ZodError ? error.issues[0]?.message ?? fallback : fallback,
    code: error instanceof AppError ? error.code : error instanceof z.ZodError ? "VALIDATION" : "INTERNAL",
  };
}

const ListQuery = z.object({ page: z.number().int().min(1).max(100000).default(1), limit: z.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).default(""), departmentId: z.string().min(1).max(191).optional() }).strict();
export type WebLeaveListQuery = z.input<typeof ListQuery>;
const ApprovalListQuery = ListQuery.extend({ queue: z.enum(["MINE", "ALL"]).optional() });
function pagination(counts: { total: number; pending: number; approved: number; rejected: number; withdrawn: number; cancel_requested: number; cancelled: number }, status: string | undefined, page: number, limit: number) {
  const key = status?.toLowerCase() as keyof typeof counts;
  const totalItems = key && key in counts ? counts[key] : counts.total;
  return { page, limit, totalItems, hasMore: page * limit < totalItems };
}

function refreshLeavePages(requestId?: string) {
  revalidatePath("/hr/nghi-phep");
  revalidatePath("/hr/nghi-phep/phe-duyet");
  revalidatePath("/timekeeping");
  if (requestId) {
    revalidatePath(`/hr/nghi-phep/${encodeURIComponent(requestId)}`);
    revalidatePath(`/hr/nghi-phep/phe-duyet/${encodeURIComponent(requestId)}`);
  }
}

export async function getMyLeaveRequestsAction(filterStatus?: string, year?: number, rawQuery: WebLeaveListQuery = {}) {
  try {
    if (year !== undefined) z.number().int().min(2020).max(2100).parse(year);
    const actor = await getActor();
    const query = ListQuery.parse(rawQuery);
    const result = await getMyLeaveRequests(actor, filterStatus, { ...query, year });
    return { ...result, data: { ...await getLeaveContext(actor, true), ...result.data,
      pagination: pagination(result.data.counts, filterStatus, query.page, query.limit), pendingDays: result.data.balance.pendingDays } };
  }
  catch (error) { return actionError(error, "Không thể tải danh sách đơn của bạn."); }
}

export async function getLeaveApprovalRequestsAction(filterStatus?: string, rawQuery: z.input<typeof ApprovalListQuery> = {}) {
  try {
    const actor = await getActor(), query = ApprovalListQuery.parse(rawQuery);
    const result = await getLeaveApprovalRequests(actor, filterStatus, query);
    const context = await getLeaveContext(actor);
    return { ...result, data: { ...result.data, departments: context.departments, approvalCounts: context.approvalCounts,
      pagination: pagination(result.data.counts, filterStatus, query.page, query.limit) } };
  }
  catch (error) { return actionError(error, "Không thể tải danh sách đơn cần phê duyệt."); }
}

export async function createMyLeaveRequestAction(rawInput: CreateLeaveRequestInput) {
  try {
    const result = await createMyLeaveRequest(await getActor(), rawInput);
    refreshLeavePages();
    return result;
  } catch (error) { return actionError(error, "Không thể nộp đơn xin nghỉ."); }
}

export async function decideLeaveRequestAction(rawInput: { requestId: string; status: "APPROVED" | "REJECTED"; rejectReason?: string; expectedUpdatedAt?: string }) {
  try {
    const result = await decideLeaveRequest(await getActor(), rawInput);
    refreshLeavePages(rawInput.requestId);
    return { ...result, data: null };
  } catch (error) { return actionError(error, "Không thể xử lý đơn nghỉ phép."); }
}

export async function approveLeaveOnBehalfAction(input: ApproveLeaveOnBehalfInput) {
  try {
    const result = await approveLeaveOnBehalf(await getActor(), input);
    refreshLeavePages(input.requestId);
    return { ...result, data: null };
  } catch (error) { return actionError(error, "Không thể duyệt thay đơn nghỉ phép."); }
}

export async function changeLeaveRequestAction(input: ChangeLeaveRequestInput) {
  try { const result = await changeLeaveRequest(await getActor(), input); refreshLeavePages(input.requestId); return { ...result, data: null }; }
  catch (error) { return actionError(error, "Không thể thay đổi trạng thái đơn."); }
}

export async function getLeaveFormContextAction() {
  try { return { success: true as const, data: await getLeaveContext(await getActor()) }; }
  catch (error) { return actionError(error, "Không thể tải người duyệt và chính sách nghỉ phép."); }
}

export async function getLeaveRequestDetailAction(id: string) {
  try {
    const actor = await requireActiveLeaveActor(await getActor());
    const detail = await getLeaveRequestDetail(actor, z.string().min(1).max(191).parse(id), true);
    return { success: true as const, data: { ...detail, isOwner: detail.request.userId === actor.userId } };
  } catch (error) { return actionError(error, "Không thể tải chi tiết đơn nghỉ phép."); }
}

export async function previewLeaveDaysAction(raw: PreviewLeaveRequestInput) {
  try {
    return { success: true as const, data: await previewMyLeaveRequest(await getActor(), raw) };
  } catch (error) { return actionError(error, "Không thể tính số ngày nghỉ."); }
}
