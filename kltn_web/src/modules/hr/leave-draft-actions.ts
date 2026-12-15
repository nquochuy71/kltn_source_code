"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getActor } from "@/lib/actor";
import { AppError, ValidationError } from "@/lib/errors";
import { requireActiveLeaveActor } from "./leave-service";
import { getLeaveDrafts, getLeaveDraft, saveLeaveDraft, deleteLeaveDraft, uploadLeaveEvidence, removeLeaveEvidence,
  LeaveIdSchema, LEAVE_FILE_LIMIT } from "./leave-drafts";

type Draft = Awaited<ReturnType<typeof getLeaveDraft>>;
export type WebLeaveDraft = Omit<Draft, "createdAt" | "updatedAt"> & { createdAt: string; updatedAt: string };
function serialize(draft: Draft): WebLeaveDraft {
  return { ...draft, createdAt: draft.createdAt.toISOString(), updatedAt: draft.updatedAt.toISOString() };
}
function failure(error: unknown, fallback: string) {
  return { success: false as const,
    error: error instanceof AppError ? error.userMessage : error instanceof z.ZodError ? error.issues[0]?.message ?? fallback : fallback,
    code: error instanceof AppError ? error.code : error instanceof z.ZodError ? "VALIDATION" : "INTERNAL",
  };
}
const revisionSchema = z.number().int().min(1);

export async function getLeaveDraftsAction(raw: { page?: number; search?: string } = {}) {
  try {
    const actor = await requireActiveLeaveActor(await getActor());
    const query = z.object({ page: z.number().int().min(1).max(100000).default(1), search: z.string().trim().max(100).default("") }).strict().parse(raw);
    const result = await getLeaveDrafts(actor, query.page, 20, query.search);
    return { success: true as const, data: { ...result, drafts: result.drafts.map(serialize) } };
  } catch (error) { return failure(error, "Không thể tải bản nháp."); }
}

export async function getLeaveDraftAction(id: string) {
  try {
    const actor = await requireActiveLeaveActor(await getActor());
    return { success: true as const, data: serialize(await getLeaveDraft(actor, LeaveIdSchema.parse(id))) };
  } catch (error) { return failure(error, "Không thể mở bản nháp."); }
}

export async function saveLeaveDraftAction(id: string, input: unknown) {
  try {
    const actor = await requireActiveLeaveActor(await getActor());
    const draft = await saveLeaveDraft(actor, LeaveIdSchema.parse(id), input);
    revalidatePath("/hr/nghi-phep");
    return { success: true as const, data: serialize(draft), message: "Đã lưu bản nháp." };
  } catch (error) { return failure(error, "Không thể lưu bản nháp."); }
}

export async function deleteLeaveDraftAction(id: string) {
  try {
    const actor = await requireActiveLeaveActor(await getActor());
    await deleteLeaveDraft(actor, LeaveIdSchema.parse(id));
    revalidatePath("/hr/nghi-phep");
    return { success: true as const, data: null, message: "Đã xóa bản nháp." };
  } catch (error) { return failure(error, "Không thể xóa bản nháp."); }
}

export async function uploadLeaveEvidenceAction(id: string, revision: number, form: FormData) {
  try {
    const actor = await requireActiveLeaveActor(await getActor());
    LeaveIdSchema.parse(id); revisionSchema.parse(revision);
    z.instanceof(FormData).parse(form);
    const file = form.get("file");
    if (!(file instanceof File) || file.size <= 0 || file.size > LEAVE_FILE_LIMIT) throw new ValidationError("Mỗi tệp phải có dữ liệu và không vượt quá 10 MB.");
    const draft = await uploadLeaveEvidence(actor, id, revision, { name: file.name, type: file.type, buffer: Buffer.from(await file.arrayBuffer()) });
    return { success: true as const, data: serialize(draft) };
  } catch (error) { return failure(error, "Không thể tải tệp đính kèm."); }
}

export async function removeLeaveEvidenceAction(id: string, revision: number) {
  try {
    const actor = await requireActiveLeaveActor(await getActor());
    const draft = await removeLeaveEvidence(actor, LeaveIdSchema.parse(id), revisionSchema.parse(revision));
    return { success: true as const, data: serialize(draft) };
  } catch (error) { return failure(error, "Không thể xóa tệp đính kèm."); }
}
