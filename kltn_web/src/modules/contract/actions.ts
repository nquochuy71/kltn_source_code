"use server";

import { revalidateSalesRecords } from "@/modules/sales/record-revalidation";
import { getActor } from "@/lib/actor";
import { parseForm } from "@/lib/form";
import { runSafe } from "@/lib/action";
import { ForbiddenError, ValidationError } from "@/lib/errors";
import { contractBillingScheduleSchema, contractNoteSchema, contractSchema } from "./schema";
import * as contract from "./service";

async function actor() {
  const a = await getActor();
  if (!a) throw new ForbiddenError("Vui lòng đăng nhập");
  return a;
}

export async function getAddendumBaseAction(customerId: string, parentId?: string, effectiveDate?: string) {
  return runSafe(async () => {
    const at = effectiveDate ? new Date(effectiveDate + "T00:00:00+07:00") : new Date();
    if (Number.isNaN(at.getTime())) throw new Error("Ngày hiệu lực không hợp lệ.");
    return contract.getAddendumBase(await actor(), customerId, parentId, at);
  });
}

export async function getAddendumChoicesAction(customerId: string) {
  return runSafe(async () => contract.getAddendumChoices(await actor(), customerId));
}

export async function suggestContractCodeAction(customerId: string) {
  return runSafe(async () => contract.suggestContractCode(customerId));
}


export async function getCustomerUncontractedServicesAction(customerId: string, type: "DINH_KY" | "VU_VIEC") {
  return runSafe(async () => contract.getCustomerUncontractedServices(await actor(), customerId, type));
}

export async function updateContractBillingScheduleAction(id: string, fd: FormData) {
  return runSafe(async () => {
    await contract.updateContractBillingSchedule(await actor(), id, parseForm(fd, contractBillingScheduleSchema));
    await revalidateSalesRecords(`/contracts/${id}`);
  });
}

export async function saveContractAction(fd: FormData) {
  return runSafe(async () => {
    const a = await actor();
    const c = await contract.saveContract(a, parseForm(fd, contractSchema));
    await revalidateSalesRecords("/customers", "/contracts", `/contracts/${c.id}`, `/customers/${c.customerId}`);
    return { id: c.id, updatedAt: c.updatedAt.toISOString() };
  });
}

export async function generateDocAction(contractId: string) {
  return runSafe(async () => {
    const res = await contract.generateContractDoc(await actor(), contractId);
    await revalidateSalesRecords(`/contracts/${contractId}`);
    return res;
  });
}

export async function uploadContractFilesAction(contractId: string, fd: FormData) {
  return runSafe(async () => {
    const a = await actor();
    const rawFiles = fd.getAll("files");
    const singleFile = fd.get("file");
    const files = (rawFiles.length > 0 ? rawFiles : [singleFile]).filter(
      (f): f is File => f instanceof File && f.size > 0
    );

    if (files.length === 0) {
      throw new ForbiddenError("Chưa chọn tệp tin hoặc tệp rỗng");
    }

    const filePayloads = await Promise.all(
      files.map(async (file) => ({
        buffer: Buffer.from(await file.arrayBuffer()),
        name: file.name,
        contentType: file.type || null,
        size: file.size,
      }))
    );

    const res = await contract.uploadContractFiles(a, contractId, filePayloads);
    await revalidateSalesRecords(`/contracts/${contractId}`);
    return res;
  });
}

export async function uploadContractFileAction(contractId: string, fd: FormData) {
  return uploadContractFilesAction(contractId, fd);
}

export async function deleteContractFileAction(contractId: string, attachmentId: string) {
  return runSafe(async () => {
    await contract.deleteContractFile(await actor(), attachmentId, contractId);
    await revalidateSalesRecords(`/contracts/${contractId}`);
  });
}

export async function updateContractNoteAction(input: unknown) {
  return runSafe(async () => {
    const a = await actor();
    const parsed = contractNoteSchema.safeParse(input);
    if (!parsed.success) throw new ValidationError("Dữ liệu ghi chú không hợp lệ.");
    const c = await contract.updateContractNote(a, parsed.data);
    await revalidateSalesRecords(`/contracts/${c.id}`);
    return { note: c.note };
  });
}

export async function setContractStatusAction(id: string, status: string) {
  return runSafe(async () => {
    await contract.setContractStatus(await actor(), id, status);
    await revalidateSalesRecords("/customers", "/contracts", `/contracts/${id}`);
  });
}

export async function deleteContractAction(id: string) {
  return runSafe(async () => {
    await contract.deleteContract(await actor(), id);
    await revalidateSalesRecords("/customers", "/contracts", `/contracts/${id}`);
  });
}

export async function suggestCodeAction(customerId: string) {
  return runSafe(async () => {
    return { code: await contract.suggestContractCode(customerId) };
  });
}

export async function renewContractAction(id: string) {
  return runSafe(async () => {
    const nc = await contract.renewContract(await actor(), id);
    await revalidateSalesRecords("/customers", "/contracts", `/contracts/${id}`);
    return { id: nc.id };
  });
}

export async function previewContractTerminationAction(id: string) {
  return runSafe(async () => contract.previewContractTermination(await actor(), id));
}

export async function terminateContractAction(
  id: string,
  syncChurned: boolean,
  serviceActions: contract.ServiceActionOnContractTermination[] = [],
  expectedVersion?: string
) {
  return runSafe(async () => {
    const a = await actor();
    await contract.terminateContract(a, id, syncChurned, serviceActions, expectedVersion);
    await revalidateSalesRecords("/customers", "/contracts", `/contracts/${id}`);
  });
}
