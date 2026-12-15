"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/lib/actor";
import { AppError } from "@/lib/errors";
import { createLeaveAllocations, decideLeaveAllocation, getAllocationContext, listLeaveAllocations, getLeaveAllocationDetail, updateLeaveAllocationDetails, type AllocationInput, type ApprovedAllocationUpdate } from "./leave-allocation-service";

function message(error: unknown) {
  return error instanceof AppError ? error.userMessage : error instanceof z.ZodError ? error.issues[0]?.message ?? "Dữ liệu không hợp lệ." : "Không thể xử lý cấp phép. Vui lòng thử lại.";
}
function failure(error: unknown) { return { success: false as const, error: message(error), code: error instanceof AppError ? error.code : error instanceof z.ZodError ? "VALIDATION" : "INTERNAL" }; }
function refresh() { revalidatePath("/nghi-phep/cap-phep"); revalidatePath("/hr/nghi-phep"); revalidatePath("/profile"); }
export async function allocationContextAction() {
  try { return { success: true as const, data: await getAllocationContext(await requireActor()) }; }
  catch (error) { return failure(error); }
}
export async function allocationListAction(input: { mine?: boolean; status?: "ALL" | "PENDING" | "APPROVED" | "REFUSED"; page?: number; q?: string; departmentId?: string }) {
  try { return { success: true as const, data: await listLeaveAllocations(await requireActor(), input) }; }
  catch (error) { return failure(error); }
}
export async function allocationCreateAction(input: AllocationInput) {
  try { const data = await createLeaveAllocations(await requireActor(), input); refresh(); return { success: true as const, data }; }
  catch (error) { return failure(error); }
}
export async function allocationDecisionAction(input: { id: string; revision: number; status: "APPROVED" | "REFUSED"; reason?: string }) {
  try { await decideLeaveAllocation(await requireActor(), input); refresh(); return { success: true as const }; }
  catch (error) { return failure(error); }
}

export async function allocationDetailAction(id: string) {
  try { return { success: true as const, data: await getLeaveAllocationDetail(await requireActor(), id) }; }
  catch (error) { return failure(error); }
}

export async function allocationDetailsUpdateAction(input: ApprovedAllocationUpdate) {
  try { await updateLeaveAllocationDetails(await requireActor(), input); refresh(); revalidatePath(`/nghi-phep/cap-phep/${encodeURIComponent(input.id)}`); return { success: true as const, data: null }; }
  catch (error) { return failure(error); }
}
