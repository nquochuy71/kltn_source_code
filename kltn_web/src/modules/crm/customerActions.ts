"use server";

import { revalidatePath } from "next/cache";
import { revalidateSalesRecords } from "@/modules/sales/record-revalidation";
import { unstable_rethrow } from "next/navigation";
import type { PipelineStage, OnboardingStatus, DocumentStatus } from "@prisma/client";
import { getActor } from "@/lib/actor";
import { parseForm } from "@/lib/form";
import { ForbiddenError, ValidationError, toUserMessage, type AppError } from "@/lib/errors";
import { runSafe, type ActionState } from "@/lib/action";
import { validateUploadBatch } from "@/lib/storage/constants";

import { customerStatusSchema } from "./status-schema";
import { customerSchema, contactSchema } from "./schema";
import { prisma } from "@/lib/db";
import { toCustomerFormData } from "./customer-profile-data";
import { requirePermission } from "@/lib/rbac";
import { fetchTaxPayer } from "@/lib/tax-payer-lookup";
import * as crm from "./service";

async function actor() {
  const a = await getActor();
  if (!a) throw new ForbiddenError("Vui lòng đăng nhập");
  return a;
}

export async function saveCustomer(
  id: string | null,
  _prev: ActionState,
  fd: FormData,
): Promise<ActionState> {
  let customerId: string;
  try {
    customerId = await crm.saveCustomer(await actor(), id, parseForm(fd, customerSchema));
    await revalidateSalesRecords("/customers", "/contracts", `/customers/${customerId}`);
  } catch (e) {
    unstable_rethrow(e);
    const err = e as AppError;
    return { ok: false, error: toUserMessage(e), fieldErrors: err?.fieldErrors };
  }
  return { ok: true, data: customerId };
}

export async function saveCustomerProfileAction(id: string, fd: FormData) {
  return runSafe(async () => {
    if (!id.trim()) throw new ValidationError("Không xác định được hồ sơ khách hàng.");
    const customerId = await crm.saveCustomer(await actor(), id, parseForm(fd, customerSchema));
    const customer = await prisma.customer.findUniqueOrThrow({ where: { id: customerId } });
    await revalidateSalesRecords("/customers", "/contracts", `/customers/${customerId}`);
    return toCustomerFormData(customer);
  });
}

export async function checkCustomerTaxCodeDuplicateAction(code: string, excludeId: string | null) {
  return crm.checkCustomerTaxCodeDuplicate(await actor(), code.trim(), excludeId);
}

export async function lookupCustomerTaxPayerAction(taxCode: unknown) {
  return runSafe(async () => {
    const current = await actor();
    await requirePermission(current.userId, current.role, "crm.create");
    const result = await fetchTaxPayer(taxCode);
    if (!result.success) throw new ValidationError(result.error);
    return { details: result.data, warning: result.warning };
  });
}

export async function transitionCustomerStatusAction(id: string, raw: unknown, form?: FormData) {
  return runSafe(async () => {
    const parsed = customerStatusSchema.safeParse(raw);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? "Dữ liệu trạng thái không hợp lệ.");
    const files = (form?.getAll("files") ?? []).filter((entry): entry is File => entry instanceof File && entry.size > 0);
    if (files.length) {
      const validation = validateUploadBatch(files);
      if (!validation.valid) throw new ValidationError(validation.error);
    }
    await crm.setServiceStatus(await actor(), id, parsed.data, await Promise.all(files.map(async (file) => ({
      buffer: Buffer.from(await file.arrayBuffer()), name: file.name, size: file.size, contentType: file.type || null,
    }))));
    if (parsed.data.contractIds.length) {
      for (const contractId of parsed.data.contractIds) revalidatePath("/contracts/" + contractId);
    }
    await revalidateSalesRecords("/customers", "/contracts", `/customers/${id}`);
  });
}

export async function setPipelineStage(id: string, stage: PipelineStage) {
  return runSafe(async () => {
    await crm.setPipelineStage(await actor(), id, stage);
    await revalidateSalesRecords("/customers", "/contracts", `/customers/${id}`);
  });
}

export async function addContact(customerId: string, fd: FormData) {
  return runSafe(async () => {
    await crm.addContact(await actor(), customerId, parseForm(fd, contactSchema));
    await revalidateSalesRecords(`/customers/${customerId}`);
  });
}

export async function removeContact(customerId: string, id: string) {
  return runSafe(async () => {
    await crm.removeContact(await actor(), customerId, id);
    await revalidateSalesRecords(`/customers/${customerId}`);
  });
}

export async function uploadAttachment(customerId: string, fd: FormData) {
  return runSafe(async () => {
    const rawEntries = [...fd.getAll("files"), ...fd.getAll("file")];
    const files = rawEntries.filter((f): f is File => f instanceof File && f.size > 0);

    if (files.length === 0) {
      throw new ValidationError("Vui lòng chọn ít nhất một tệp tin hợp lệ.");
    }

    const validation = validateUploadBatch(files);
    if (!validation.valid) {
      throw new ValidationError(validation.error);
    }

    const filePayloads = await Promise.all(
      files.map(async (file) => ({
        buffer: Buffer.from(await file.arrayBuffer()),
        name: file.name,
        contentType: file.type || null,
        size: file.size,
      }))
    );

    await crm.uploadAttachments(await actor(), customerId, filePayloads);
    await revalidateSalesRecords(`/customers/${customerId}`);
  });
}


export async function changeOnboardingStatus(customerId: string, toStatus: OnboardingStatus, reason?: string) {
  return runSafe(async () => {
    await crm.changeOnboardingStatus(await actor(), customerId, toStatus, reason);
    await revalidateSalesRecords("/customers", "/contracts", `/customers/${customerId}`);
  });
}

export async function addOnboardingDocument(customerId: string, name: string, required: boolean) {
  return runSafe(async () => {
    await crm.addOnboardingDocument(await actor(), customerId, name, required);
    await revalidateSalesRecords(`/customers/${customerId}`);
  });
}

export async function updateOnboardingDocumentStatus(customerId: string, documentId: string, status: DocumentStatus, note?: string) {
  return runSafe(async () => {
    await crm.updateOnboardingDocumentStatus(await actor(), documentId, status, note);
    await revalidateSalesRecords(`/customers/${customerId}`);
  });
}

export async function deleteOnboardingDocument(customerId: string, documentId: string) {
  return runSafe(async () => {
    await crm.deleteOnboardingDocument(await actor(), documentId);
    await revalidateSalesRecords(`/customers/${customerId}`);
  });
}

export async function updateCustomerServiceStatusAction(
  customerId: string,
  customerServiceId: string,
  status: "PENDING" | "ACTIVE" | "PAUSED" | "ENDED",
  reason?: string,
  effectiveAt?: string,
) {
  return runSafe(async () => {
    await crm.updateCustomerServiceStatus(await actor(), customerServiceId, status, reason, effectiveAt);
    await revalidateSalesRecords(`/customers/${customerId}`);
    revalidatePath("/work");
    revalidatePath("/tasks");
  });
}

export async function activateCustomerAndServicesAction(
  customerId: string,
  serviceIds: string[],
  taxData?: {
    taxCode?: string | null;
    taxAgent?: string | null;
    vatMethod?: string | null;
    taxPeriod?: string | null;
    firstTaxPeriod?: string | null;
    serviceStartDate?: string | null;
  },
) {
  return runSafe(async () => {
    await crm.activateCustomerAndServices(await actor(), customerId, serviceIds, taxData);
    await revalidateSalesRecords("/customers", "/contracts", `/customers/${customerId}`, "/work", "/tasks");
  });
}

export async function syncCustomerServicesFromContractsAction(customerId: string) {
  return runSafe(async () => {
    await crm.syncCustomerServicesFromContracts(await actor(), customerId);
    await revalidateSalesRecords("/customers", "/contracts", `/customers/${customerId}`, "/work", "/tasks");
  });
}

