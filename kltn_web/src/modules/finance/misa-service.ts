import "server-only";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { MisaInvoiceIssue, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getMisaConfig, type MisaConfig } from "./misa-config";
import { MisaApiError, misaCode, misaData, misaField, misaRequest, misaRows, misaText, safeMisaUrl } from "./misa-client";
import { buildMisaPayload, misaPayloadHash } from "./misa-payload";
import { buildInvoiceDataSnapshot, invoiceDataInputSchema, invoiceDataSnapshotSchema, type InvoiceDataSnapshot } from "./invoice-data";
import { invoiceDraftInputSchema, invoiceDraftSnapshotSchema } from "./invoice-draft";
import { invoiceBusinessDate, invoiceDocumentInputSchema } from "./invoice-workflow";
import { invoiceDocumentFields } from "./invoice-field-errors";
import { hasEffectivePermission } from "@/lib/rbac";
import { isDefinitiveMisaRejection, isMisaPublicationLocked, misaActiveDispatchWhere, misaReconcileDelay, MISA_DISPATCH_LEASE_MS } from "./misa-outcome";
import { assertMisaInvoiceDate, misaInvoiceDateSchema, MisaDateError, savedMisaInvoiceDate, storedMisaDateInput } from "./misa-invoice-date";

export function misaIssueView(issue: MisaInvoiceIssue | null) {
  return issue ? {
    id: issue.id, status: issue.status, environment: issue.environment, series: issue.series,
    invoiceNo: issue.invoiceNo, transactionId: issue.transactionId, errorCode: issue.errorCode,
    publishStatus: issue.publishStatus, sendTaxStatus: issue.sendTaxStatus, invoiceCode: issue.invoiceCode,
    invoiceDate: savedMisaInvoiceDate(issue),
    previewedAt: issue.previewedAt?.toISOString() ?? null, attemptedAt: issue.attemptedAt?.toISOString() ?? null,
    checkedAt: issue.checkedAt?.toISOString() ?? null,
    queuedAt: issue.queuedAt?.toISOString() ?? null, nextRunAt: issue.nextRunAt?.toISOString() ?? null,
    reconcileAttempts: issue.reconcileAttempts, lastCheckError: issue.lastCheckError,
  } : null;
}
type DbTx = Prisma.TransactionClient;
function audit(tx: DbTx, userId: string | null, invoiceId: string, action: string, detail: object) {
  return tx.auditLog.create({ data: { userId, entityType: "Invoice", entityId: invoiceId, action: `finance.misa.${action}`, detail: JSON.stringify({ environment: "TEST", ...detail }) } });
}
async function lockInvoice(tx: DbTx, invoiceId: string) {
  await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId} FOR UPDATE`;
}
async function invoiceSnapshot(tx: DbTx, invoiceId: string, allowDraft = false) {
  const invoice = await tx.invoice.findFirst({
    where: { id: invoiceId, deletedAt: null, customer: { deletedAt: null } },
    include: { vatDemo: true, customer: { select: { name: true, taxCode: true, address: true } }, contract: { select: { serviceType: true, customerId: true, deletedAt: true } } },
  });
  if (!invoice || invoice.isOpening || (!allowDraft && invoice.status === "DRAFT") || (invoice.currency && invoice.currency !== "VND")) throw new Error("Cần hóa đơn dịch vụ VND đã xác nhận trước khi phát hành MISA.");
  if (!invoice.issueDate) throw new Error("Vui lòng chọn ngày chứng từ trước khi xem trước hoặc phát hành MISA.");
  const stored = invoiceDataSnapshotSchema.safeParse(invoice.vatDemo?.snapshot);
  let snapshot: InvoiceDataSnapshot;
  if (stored.success) snapshot = stored.data;
  else if (invoice.status === "DRAFT") {
    const draft = invoiceDraftSnapshotSchema.safeParse(invoice.vatDemo?.snapshot);
    if (!draft.success || draft.data.fields.customerId !== invoice.customerId || draft.data.fields.invoiceId !== invoiceId) throw new Error("Cần gửi dữ liệu hiện tại trên form nháp để xem trước MISA.");
    const fields = draft.data.fields;
    const input = invoiceDataInputSchema.parse({ invoiceId, sellerName: fields.sellerName, sellerTaxCode: fields.sellerTaxCode, sellerAddress: fields.sellerAddress, sellerPhone: fields.sellerPhone, sellerBankAccount: fields.sellerBankAccount, buyerAddress: fields.buyerAddress, description: fields.description, issueDate: fields.issueDate, paymentMethod: fields.paymentMethod });
    snapshot = buildInvoiceDataSnapshot({ ...input, netAmount: fields.netAmount }, invoice);
  } else {
    if (invoice.vatDemo) throw new Error("Dữ liệu chi tiết hóa đơn không hợp lệ; không gửi MISA.");
    // Prepare a separate e-invoice from persisted receivable/contract/customer data.
    // Do not edit the posted receivable or invent missing business values.
    const service = invoice.contract?.serviceType?.trim();
    if (!service || invoice.contract?.deletedAt || invoice.contract?.customerId !== invoice.customerId || !invoice.period) throw new Error("Chứng từ thiếu thông tin dịch vụ/hợp đồng hoặc kỳ phí để lập hóa đơn MISA.");
    if (!invoice.customer.name?.trim() || !invoice.customer.taxCode?.trim() || !invoice.customer.address?.trim()) throw new Error("Hồ sơ khách hàng thiếu tên, mã số thuế hoặc địa chỉ để lập hóa đơn MISA.");
    const input = invoiceDataInputSchema.parse({ invoiceId, buyerAddress: invoice.customer.address, description: `${service} kỳ ${invoice.period}`, issueDate: invoiceBusinessDate(invoice.issueDate), paymentMethod: "TM/CK" });
    snapshot = buildInvoiceDataSnapshot(input, invoice);
  }
  if (snapshot.gross !== invoice.amount.toString() || snapshot.vatPercent !== invoice.vatPercent || snapshot.issueDate !== invoiceBusinessDate(invoice.issueDate) || snapshot.period !== invoice.period) throw new Error("Dữ liệu hóa đơn không khớp số tiền, VAT, ngày lập hoặc kỳ phí đã lưu.");
  return snapshot;
}
function ensureAccount(issue: MisaInvoiceIssue, config: MisaConfig) {
  if (issue.environment !== "TEST" || issue.accountKey !== config.accountKey || issue.series !== config.series) throw new Error("Cấu hình MISA đã đổi so với lần chuẩn bị. Khôi phục đúng tài khoản/ký hiệu để tra cứu, không phát hành lại.");
}
function validCertificate(row: Record<string, unknown>, config: MisaConfig) {
  const from = Date.parse(String(misaField(row, "EffectiveTime"))), to = Date.parse(String(misaField(row, "ExpirationTime")));
  return misaText(misaField(row, "CertificateSN"))?.toUpperCase() === config.certificateSerial.toUpperCase()
    && /SANDBOX/i.test(String(misaField(row, "AuthOrganizeName"))) && misaField(row, "IsAutoSign") === true
    && Number.isFinite(from) && Number.isFinite(to) && from <= Date.now() && to > Date.now();
}
export async function checkMisaSetup(config = getMisaConfig()) {
  const [templatesResponse, certificatesResponse] = await Promise.all([
    misaRequest(config, `/invoice/templates?invoiceWithCode=false&ticket=false&year=20${config.series.slice(2, 4)}`),
    misaRequest(config, "/invoice/get-certificates"),
  ]);
  const templates = misaRows(misaField(templatesResponse, "Data"));
  const template = templates.find((row) => misaField(row, "InvSeries") === config.series && misaField(row, "InvTemplateNo") === "1" && misaField(row, "Inactive") === false && misaField(row, "IsSendSummary") === false);
  if (!template) throw new Error("Không tìm thấy mẫu GTGT không mã đang sử dụng, không gửi bảng tổng hợp, đúng ký hiệu đã cấu hình.");
  const certificates = misaRows(misaField(certificatesResponse, "Data"));
  // Publishing SignType=2 does not expose a serial selector in this API contract.
  // Do not validate one certificate but accidentally let MISA choose a different one.
  if (certificates.length !== 1) throw new Error("Bản tích hợp test chỉ hỗ trợ đơn vị có đúng một chứng thư từ xa. Cần MISA xác nhận chứng thư ký trước khi tiếp tục.");
  const certificate = certificates.find((row) => validCertificate(row, config));
  if (!certificate) throw new Error("Chưa có đúng chứng thư SANDBOX còn hạn, hỗ trợ tự ký. Kiểm tra MISA_TEST_CERTIFICATE_SERIAL.");
  return { series: config.series, templateName: String(misaField(template, "TemplateName") ?? ""), sellerName: String(misaField(certificate, "AuthOrganizeName")), expiresAt: String(misaField(certificate, "ExpirationTime")) };
}

/** MISA requires InvDate for rendering. An illustrative date never becomes a publication date. */
async function renderMisaPreview(snapshot: InvoiceDataSnapshot, invoiceId: string, userId: string, dateInput?: unknown) {
  const previewDate = dateInput === undefined ? snapshot.issueDate : misaInvoiceDateSchema.parse(dateInput).invoiceDate;
  const dateSource = dateInput === undefined ? "document" as const : "chosen" as const;
  const config = getMisaConfig();
  const refId = randomUUID();
  const payload = buildMisaPayload(snapshot, refId, config.series, previewDate);
  const setup = await checkMisaSetup(config);
  const response = await misaRequest(config, "/invoice/unpublishview", payload);
  const previewUrl = safeMisaUrl(misaField(response, "Data"));
  await audit(prisma, userId, invoiceId, "preview", { refId, previewDate, dateSource, previewOnly: true });
  return { previewUrl, previewDate, dateSource, publishable: false as const, ...setup };
}

/** Viewing never creates/refreshes a publishable request, or overwrites a chosen date. */
export async function previewMisaInvoice(invoiceId: string, userId: string, dateInput?: unknown) {
  const snapshot = await prisma.$transaction(async tx => {
    await lockInvoice(tx, invoiceId);
    const existing = await tx.misaInvoiceIssue.findUnique({ where: { invoiceId } });
    if (isMisaPublicationLocked(existing)) throw new Error("Hóa đơn đang chờ hoặc đã gửi phát hành. Không được tạo bản xem thử thay thế.");
    return invoiceSnapshot(tx, invoiceId, true);
  });
  return renderMisaPreview(snapshot, invoiceId, userId, dateInput);
}

/** A draft preview never saves/posts an invoice or creates a publishable MISA request. */
export async function previewMisaDraft(raw: unknown, userId: string, dateInput?: unknown) {
  const fields = invoiceDraftInputSchema.parse(raw);
  const input = invoiceDocumentInputSchema.parse(invoiceDocumentFields(fields));
  const existing = await prisma.invoice.findUnique({ where: { id: fields.invoiceId }, select: {
    status: true, deletedAt: true, isOpening: true, currency: true, paidAmount: true,
    misaIssue: { select: { status: true, attemptedAt: true } },
  } });
  if (existing && (existing.deletedAt || existing.status !== "DRAFT" || existing.isOpening || existing.paidAmount !== 0n || (existing.currency && existing.currency !== "VND"))) throw new Error("Chứng từ không còn là nháp dịch vụ VND chưa thanh toán. Vui lòng tải lại.");
  if (isMisaPublicationLocked(existing?.misaIssue)) throw new Error("Hóa đơn đang chờ hoặc đã gửi phát hành. Không được xem trước bằng dữ liệu nháp thay thế.");
  const customer = await prisma.customer.findFirst({ where: { id: fields.customerId, deletedAt: null }, select: { name: true, taxCode: true } });
  if (!customer) throw new Error("Không tìm thấy khách hàng của bản nháp.");
  if (fields.contractId && !await prisma.contract.findFirst({ where: { id: fields.contractId, customerId: fields.customerId, deletedAt: null, status: "ACTIVE" }, select: { id: true } })) throw new Error("Hợp đồng không thuộc khách hàng hoặc không còn hoạt động.");
  const snapshot = buildInvoiceDataSnapshot(input, {
    number: null, period: fields.period, amount: BigInt(fields.amount), vatPercent: fields.vatPercent, customer,
  });
  return renderMisaPreview(snapshot, fields.invoiceId, userId, dateInput);
}

export async function prepareMisaInvoice(invoiceId: string, userId: string, dateInput?: unknown) {
  const input = misaInvoiceDateSchema.parse(dateInput);
  await assertMisaInvoiceDate(input);
  const config = getMisaConfig();
  const setup = await checkMisaSetup(config);
  const issue = await prisma.$transaction(async (tx) => {
    await lockInvoice(tx, invoiceId);
    const snapshot = await invoiceSnapshot(tx, invoiceId, true);
    const existing = await tx.misaInvoiceIssue.findUnique({ where: { invoiceId } });
    if (existing) {
      ensureAccount(existing, config);
      if (isMisaPublicationLocked(existing)) throw new Error("Hóa đơn đang chờ hoặc đã gửi phát hành. Hệ thống sẽ tự đối soát; không tạo yêu cầu mới.");
    }
    const date = await assertMisaInvoiceDate(input, tx);
    const id = existing?.id ?? randomUUID();
    const payload = buildMisaPayload(snapshot, id, config.series, date.invoiceDate);
    const data = { invoiceDate: date.invoiceDate,
      payload, payloadHash: misaPayloadHash(payload), status: "PREVIEWED" as const, previewedAt: null, errorCode: null,
      attemptedAt: null, queuedAt: null, queuedById: null, nextRunAt: null, reconcileAttempts: 0, lastCheckError: null };
    const saved = await tx.misaInvoiceIssue.upsert({ where: { invoiceId },
      create: { id, invoiceId, accountKey: config.accountKey, series: config.series, templateNo: "1", ...data }, update: data,
    });
    await audit(tx, userId, invoiceId, "prepare", { refId: id, payloadHash: saved.payloadHash, previousStatus: existing?.status, previousError: existing?.errorCode, previousAttemptedAt: existing?.attemptedAt, invoiceDate: date.invoiceDate, documentDate: snapshot.issueDate });
    return saved;
  });
  const response = await misaRequest(config, "/invoice/unpublishview", issue.payload);
  const previewUrl = safeMisaUrl(misaField(response, "Data"));
  await prisma.$transaction(async (tx) => {
    await lockInvoice(tx, invoiceId);
    const current = await tx.misaInvoiceIssue.findUniqueOrThrow({ where: { invoiceId } });
    const snapshot = await invoiceSnapshot(tx, invoiceId, true);
    if (current.status !== "PREVIEWED" || current.attemptedAt || current.payloadHash !== issue.payloadHash || misaPayloadHash(buildMisaPayload(snapshot, issue.id, config.series, current.invoiceDate ?? "")) !== issue.payloadHash) throw new Error("Dữ liệu đã thay đổi. Hãy xem trước lại.");
    await tx.misaInvoiceIssue.update({ where: { invoiceId }, data: { previewedAt: new Date() } });
    await audit(tx, userId, invoiceId, "preview", { refId: issue.id, payloadHash: issue.payloadHash });
  });
  return { previewUrl, refId: issue.id, payloadHash: issue.payloadHash, publishable: true as const, ...setup };
}

export async function publishMisaInvoice(invoiceId: string, refId: string, payloadHash: string, userId: string) {
  const config = getMisaConfig();
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`misa:${config.accountKey}:${config.series}`}))::text AS locked`;
    await lockInvoice(tx, invoiceId);
    const snapshot = await invoiceSnapshot(tx, invoiceId);
    const issue = await tx.misaInvoiceIssue.findUnique({ where: { invoiceId } });
    if (!issue) throw new Error("Cần xem trước trên MISA trước khi phát hành.");
    ensureAccount(issue, config);
    // Retrying the same user action only observes the durable request, never enqueues it twice.
    if (["ISSUED", "QUEUED", "PUBLISHING", "UNKNOWN"].includes(issue.status)) return;
    if (issue.status !== "PREVIEWED" || issue.attemptedAt) throw new Error("Yêu cầu đã gửi hoặc chưa rõ kết quả. Chỉ được tra cứu; không tự phát hành lại.");
    const date = await assertMisaInvoiceDate(storedMisaDateInput(issue), tx);
    if (issue.id !== refId || issue.payloadHash !== payloadHash || misaPayloadHash(buildMisaPayload(snapshot, issue.id, config.series, date.invoiceDate)) !== payloadHash) throw new Error("Bản xem trước không còn khớp dữ liệu. Hãy xem trước lại.");
    if (!issue.previewedAt || Date.now() - issue.previewedAt.getTime() > 4 * 60_000) throw new Error("Bản xem trước đã hết hạn. Hãy xem trước lại trước khi phát hành.");
    const now = new Date();
    await tx.misaInvoiceIssue.update({ where: { invoiceId }, data: { status: "QUEUED", queuedAt: now, queuedById: userId, nextRunAt: now, errorCode: null, lastCheckError: null } });
    await audit(tx, userId, invoiceId, "queued", { refId: issue.id, payloadHash });
  });
  // Try one queue item now; the scheduler continues durable jobs even after this browser closes.
  try { await processMisaQueue(); }
  catch {
    // The queued consent is already committed. Failure while handling another job
    // must not report this invoice as rejected or encourage another publication.
    // The scheduler will recover from the durable QUEUED/PUBLISHING state.
  }
  return misaIssueView(await prisma.misaInvoiceIssue.findUniqueOrThrow({ where: { invoiceId } }));
}

async function finishPublication(issue: MisaInvoiceIssue, status: "ISSUED" | "FAILED" | "UNKNOWN", data: Prisma.MisaInvoiceIssueUpdateInput) {
  return prisma.$transaction(async (tx) => {
    await lockInvoice(tx, issue.invoiceId);
    const current = await tx.misaInvoiceIssue.findUniqueOrThrow({ where: { invoiceId: issue.invoiceId } });
    // A late worker must never overwrite a completed reconciliation or a newer attempt.
    if (!["PUBLISHING", "UNKNOWN"].includes(current.status) || current.attemptedAt?.getTime() !== issue.attemptedAt?.getTime()) return current;
    if (current.status === "UNKNOWN" && status === "UNKNOWN") return current;
    const saved = await tx.misaInvoiceIssue.update({ where: { id: issue.id }, data: {
      ...data, status, nextRunAt: status === "UNKNOWN" ? new Date(Date.now() + 30_000) : null,
    } });
    await audit(tx, issue.queuedById, issue.invoiceId, status === "ISSUED" ? "issued" : status === "FAILED" ? "rejected" : "unknown", {
      refId: issue.id, payloadHash: issue.payloadHash, invoiceNo: saved.invoiceNo, errorCode: saved.errorCode,
    });
    return saved;
  });
}

async function dispatchQueuedInvoice(issue: MisaInvoiceIssue, config: MisaConfig) {
  let receivedIdentity: { transactionId?: string; invoiceNo?: string } = {};
  try {
    await assertMisaInvoiceDate(storedMisaDateInput(issue));
    const deadline = issue.attemptedAt ? issue.attemptedAt.getTime() + MISA_DISPATCH_LEASE_MS : Date.now();
    const response = await misaRequest(config, "/invoice/publishing", { SignType: 2, InvoiceData: [issue.payload] }, 90_000, deadline);
    const data = misaData(misaField(response, "Data"));
    const rows = misaRows(misaField(response, "publishInvoiceResult") ?? misaField(data, "publishInvoiceResult") ?? data);
    const row = rows.length === 1 && misaField(rows[0], "RefID") === issue.id ? rows[0] : null;
    const code = misaCode(misaField(row, "ErrorCode"));
    const transactionId = misaText(misaField(row, "TransactionID")), invoiceNo = misaText(misaField(row, "InvNo"));
    // Keep usable provider identifiers even if the overall response is not conclusive.
    // Never attach identifiers from a different reference or series to this invoice.
    if (row && misaField(row, "InvSeries") === issue.series) receivedIdentity = {
      ...(transactionId ? { transactionId } : {}), ...(invoiceNo ? { invoiceNo } : {}),
    };
    if (row && code && isDefinitiveMisaRejection(code) && !transactionId && !invoiceNo && (!misaField(row, "InvSeries") || misaField(row, "InvSeries") === issue.series)) {
      return finishPublication(issue, "FAILED", { errorCode: code });
    }
    if (!row || misaField(row, "ErrorCode") || !transactionId || !invoiceNo || misaField(row, "InvSeries") !== issue.series) throw new MisaApiError(code ?? "UNCONFIRMED_PUBLISH_RESULT", "PUBLISH");
    return await finishPublication(issue, "ISSUED", {
      transactionId, invoiceNo, invoiceCode: misaText(misaField(row, "InvCode")), errorCode: null, lastCheckError: null,
    });
  } catch (error) {
    const code = error instanceof MisaApiError || error instanceof MisaDateError ? error.code : "UNCONFIRMED_PUBLISH_RESULT";
    // TOKEN failure proves the publishing POST was never made. Other failures need explicit provider evidence.
    const rejected = error instanceof MisaDateError || (error instanceof MisaApiError && (error.operation === "TOKEN" || (error.providerRejected && isDefinitiveMisaRejection(code))));
    return finishPublication(issue, rejected ? "FAILED" : "UNKNOWN", { ...receivedIdentity, errorCode: code });
  }
}

async function reconcileMisaInvoice(invoiceId: string, userId: string | null, config: MisaConfig) {
  const claim = await prisma.$transaction(async (tx) => {
    await lockInvoice(tx, invoiceId);
    const issue = await tx.misaInvoiceIssue.findUniqueOrThrow({ where: { invoiceId } });
    ensureAccount(issue, config);
    if (!["PUBLISHING", "UNKNOWN"].includes(issue.status)) return { issue, check: false };
    if (issue.status === "PUBLISHING" && issue.attemptedAt && Date.now() - issue.attemptedAt.getTime() < MISA_DISPATCH_LEASE_MS) return { issue, check: false };
    if (issue.nextRunAt && issue.nextRunAt.getTime() > Date.now()) return { issue, check: false };
    // The next-run lease also keeps multiple workers from polling this request simultaneously.
    const saved = await tx.misaInvoiceIssue.update({ where: { id: issue.id }, data: {
      status: "UNKNOWN", reconcileAttempts: { increment: 1 }, nextRunAt: new Date(Date.now() + 120_000),
      ...(issue.status === "PUBLISHING" ? { errorCode: "WORKER_RESULT_UNCONFIRMED" } : {}),
    } });
    return { issue: saved, check: true };
  });
  if (!claim.check) return claim.issue;
  const issue = claim.issue;
  let outcome: Prisma.MisaInvoiceIssueUpdateInput = {};
  let checkError: string | null = null;
  try {
    const inputType = issue.transactionId ? 1 : 2;
    const response = await misaRequest(config, `/invoice/status?inputType=${inputType}&invoiceWithCode=false&invoiceCalcu=false`, [issue.transactionId ?? issue.id]);
    const rows = misaRows(misaField(response, "Data"));
    if (rows.length === 0 && isDefinitiveMisaRejection(issue.errorCode) && !issue.transactionId && !issue.invoiceNo) {
      // Older versions treated explicit pre-issuance rejection codes as UNKNOWN.
      // Recover only after a successful lookup confirms no published invoice.
      outcome = { status: "FAILED", errorCode: issue.errorCode };
    } else if (rows.length !== 1) checkError = rows.length === 0 ? "PROVIDER_NOT_FOUND" : "AMBIGUOUS_STATUS_RESULT";
    else {
      const row = rows[0];
      const transactionId = misaText(misaField(row, "TransactionID"));
      const code = misaCode(misaField(row, "ErrorCode"));
      const invoiceNo = misaText(misaField(row, "InvNo"));
      const sameReference = (!misaField(row, "RefID") || misaField(row, "RefID") === issue.id)
        && (!misaField(row, "InvSeries") || misaField(row, "InvSeries") === issue.series)
        && (!issue.transactionId || transactionId === issue.transactionId)
        && (!issue.invoiceNo || !invoiceNo || invoiceNo === issue.invoiceNo);
      const publishStatus = misaField(row, "PublishStatus"), statusCode = misaField(row, "StatusCode"), sendTaxStatus = misaField(row, "SendTaxStatus");
      const success = publishStatus === 1 || (publishStatus === undefined && statusCode === 1);
      if (!sameReference || (publishStatus !== undefined && statusCode !== undefined && (publishStatus === 1) !== (statusCode === 1))) checkError = "STATUS_IDENTITY_MISMATCH";
      else if (success && transactionId && misaField(row, "IsDelete") !== true && !misaField(row, "ErrorCode")) {
        outcome = { status: "ISSUED", transactionId, invoiceNo: invoiceNo ?? issue.invoiceNo, errorCode: null,
          publishStatus: typeof publishStatus === "number" ? publishStatus : null,
          sendTaxStatus: typeof sendTaxStatus === "number" ? sendTaxStatus : null, invoiceCode: misaText(misaField(row, "InvoiceCode")) };
      } else if (code && isDefinitiveMisaRejection(code) && !transactionId && !invoiceNo && !issue.transactionId && !issue.invoiceNo && !success) outcome = { status: "FAILED", errorCode: code };
      else checkError = code ?? "PROVIDER_STATUS_REQUIRES_REVIEW";
    }
  } catch (error) { checkError = error instanceof MisaApiError ? error.code : "STATUS_LOOKUP_FAILED"; }
  return prisma.$transaction(async (tx) => {
    await lockInvoice(tx, invoiceId);
    const current = await tx.misaInvoiceIssue.findUniqueOrThrow({ where: { invoiceId } });
    if (current.status !== "UNKNOWN" || current.reconcileAttempts !== issue.reconcileAttempts
      || current.attemptedAt?.getTime() !== issue.attemptedAt?.getTime() || current.payloadHash !== issue.payloadHash) return current;
    const resolved = outcome.status === "ISSUED" || outcome.status === "FAILED";
    const saved = await tx.misaInvoiceIssue.update({ where: { id: issue.id }, data: {
      ...outcome, checkedAt: new Date(), lastCheckError: checkError,
      nextRunAt: resolved ? null : new Date(Date.now() + misaReconcileDelay(issue.reconcileAttempts)),
    } });
    await audit(tx, userId, invoiceId, "statusChecked", { refId: issue.id, status: saved.status, checkError, attempt: issue.reconcileAttempts });
    return saved;
  });
}

export async function syncMisaInvoice(invoiceId: string, userId: string) {
  const config = getMisaConfig();
  const issue = await prisma.misaInvoiceIssue.findUnique({ where: { invoiceId } });
  if (!issue || !issue.attemptedAt) throw new Error("Hóa đơn chưa gửi phát hành MISA.");
  return misaIssueView(await reconcileMisaInvoice(invoiceId, userId, config));
}

async function reconcileNextMisaInvoice(config: MisaConfig) {
  const scope = { accountKey: config.accountKey, series: config.series };
  const now = new Date();
  const stats = { reconciled: 0, issued: 0, failed: 0 };
  // Choose the next due lookup, not the oldest unresolved invoice forever.
  // This lane only reconciles; its outcome never gates another invoice's dispatch.
  const unresolved = await prisma.misaInvoiceIssue.findFirst({ where: { ...scope, AND: [
    { OR: [{ nextRunAt: null }, { nextRunAt: { lte: now } }] },
    { OR: [{ status: "UNKNOWN" }, { status: "PUBLISHING", OR: [
      { attemptedAt: null }, { attemptedAt: { lte: new Date(now.getTime() - MISA_DISPATCH_LEASE_MS) } },
    ] }] },
  ] }, orderBy: [{ nextRunAt: { sort: "asc", nulls: "first" } }, { id: "asc" }] });
  if (unresolved) {
    const checked = await reconcileMisaInvoice(unresolved.invoiceId, null, config);
    stats.reconciled = checked.reconcileAttempts > unresolved.reconcileAttempts ? 1 : 0;
    if (checked.status === "ISSUED") stats.issued++;
    if (checked.status === "FAILED") stats.failed++;
  }
  return stats;
}

async function dispatchNextMisaInvoice(config: MisaConfig) {
  const scope = { accountKey: config.accountKey, series: config.series };
  const stats = { issued: 0, failed: 0, waiting: false };
  // Serialize active HTTP work only. UNKNOWN remains locked on its own invoice,
  // and an expired worker lease must not stop all future invoices in this series.
  if (await prisma.misaInvoiceIssue.findFirst({ where: { ...scope, ...misaActiveDispatchWhere() }, select: { id: true } })) return { ...stats, waiting: true };
  const head = await prisma.misaInvoiceIssue.findFirst({ where: { ...scope, status: "QUEUED" }, orderBy: [{ queuedAt: "asc" }, { id: "asc" }] });
  if (!head) return stats;
  if (head.nextRunAt && head.nextRunAt.getTime() > Date.now()) return { ...stats, waiting: true };
  // Recheck the original consenting person's current account and DB permissions before dispatch.
  const actor = head.queuedById ? await prisma.user.findUnique({ where: { id: head.queuedById }, select: { id: true, role: true, active: true, deletedAt: true } }) : null;
  const authorized = Boolean(actor?.active && !actor.deletedAt && await hasEffectivePermission(actor.id, "finance.invoice", actor.role));
  if (authorized) {
    try { await checkMisaSetup(config); }
    catch (error) {
      const code = error instanceof MisaApiError ? error.code : "PRECHECK_FAILED";
      await prisma.misaInvoiceIssue.updateMany({ where: { id: head.id, status: "QUEUED" }, data: { lastCheckError: code, nextRunAt: new Date(Date.now() + 60_000) } });
      return { ...stats, waiting: true };
    }
  }
  const claim = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`misa:${config.accountKey}:${config.series}`}))::text AS locked`;
    if (await tx.misaInvoiceIssue.findFirst({ where: { ...scope, ...misaActiveDispatchWhere() }, select: { id: true } })) return null;
    const first = await tx.misaInvoiceIssue.findFirst({ where: { ...scope, status: "QUEUED" }, orderBy: [{ queuedAt: "asc" }, { id: "asc" }] });
    if (!first || first.id !== head.id || (first.nextRunAt && first.nextRunAt.getTime() > Date.now())) return null;
    await lockInvoice(tx, first.invoiceId);
    let invalid = authorized ? null : "QUEUE_AUTHORIZATION_REVOKED";
    if (!invalid) {
      try {
        const snapshot = await invoiceSnapshot(tx, first.invoiceId);
        const date = await assertMisaInvoiceDate(storedMisaDateInput(first), tx);
        const payload = buildMisaPayload(snapshot, first.id, config.series, date.invoiceDate);
        // PostgreSQL jsonb reorders object keys. Compare persisted content without
        // key-order dependence, while retaining the original preview hash format.
        if (misaPayloadHash(payload) !== first.payloadHash || !isDeepStrictEqual(first.payload, payload)) invalid = "QUEUED_DOCUMENT_CHANGED";
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && /^P\d{4}$/.test(String(error.code))) throw error;
        invalid = error instanceof MisaDateError ? error.code : "QUEUED_DOCUMENT_INVALID";
      }
    }
    const now = new Date();
    const saved = await tx.misaInvoiceIssue.update({ where: { id: first.id }, data: invalid
      ? { status: "FAILED", errorCode: invalid, nextRunAt: null }
      : { status: "PUBLISHING", attemptedAt: now, nextRunAt: new Date(now.getTime() + MISA_DISPATCH_LEASE_MS), errorCode: null, lastCheckError: null } });
    await audit(tx, actor?.id ?? null, first.invoiceId, invalid ? "queueRejected" : "publishRequested", { refId: first.id, payloadHash: first.payloadHash, errorCode: invalid });
    return { issue: saved, send: !invalid };
  });
  if (!claim) return { ...stats, waiting: true };
  const result = claim.send ? await dispatchQueuedInvoice(claim.issue, config) : claim.issue;
  if (result.status === "ISSUED") stats.issued++;
  if (result.status === "FAILED") stats.failed++;
  return { ...stats, waiting: result.status === "PUBLISHING" };
}

/** Runs consented jobs without letting unresolved invoices monopolize the series. */
export async function processMisaQueue() {
  const config = getMisaConfig();
  // A slow/failed status lookup must not prevent the independent dispatch lane
  // from running. Await both lanes so no work is left detached from the request.
  const [dispatch, reconciliation] = await Promise.allSettled([
    dispatchNextMisaInvoice(config), reconcileNextMisaInvoice(config),
  ]);
  if (dispatch.status === "rejected") throw dispatch.reason;
  if (reconciliation.status === "rejected") throw reconciliation.reason;
  return {
    ...dispatch.value, reconciled: reconciliation.value.reconciled,
    issued: dispatch.value.issued + reconciliation.value.issued,
    failed: dispatch.value.failed + reconciliation.value.failed,
  };
}

export async function downloadMisaInvoice(invoiceId: string, format: "Pdf" | "Xml") {
  const config = getMisaConfig();
  const issue = await prisma.misaInvoiceIssue.findUnique({ where: { invoiceId } });
  if (!issue || issue.status !== "ISSUED" || !issue.transactionId) throw new Error("Chỉ tải hóa đơn đã xác nhận phát hành MISA.");
  ensureAccount(issue, config);
  const response = await misaRequest(config, `/invoice/Download?downloadDataType=${format}&invoiceWithCode=false&invoiceCalcu=false`, [issue.transactionId]);
  const row = misaRows(misaField(response, "Data")).find((item) => misaField(item, "TransactionID") === issue.transactionId);
  if (!row || misaField(row, "ErrorCode")) throw new Error("MISA chưa cung cấp được tệp hóa đơn.");
  const raw = misaText(misaField(row, "data")) ?? misaText(misaField(row, "FileData"));
  if (!raw) throw new Error("MISA trả về tệp trống.");
  const content = format === "Xml" && raw.trimStart().startsWith("<") ? Buffer.from(raw, "utf8") : /^[A-Za-z0-9+/=\r\n]+$/.test(raw) ? Buffer.from(raw, "base64") : Buffer.alloc(0);
  if (!content.length || content.length > 8 * 1024 * 1024 || (format === "Pdf" && content.subarray(0, 5).toString() !== "%PDF-") || (format === "Xml" && !content.toString("utf8").trimStart().startsWith("<"))) throw new Error("Định dạng tệp MISA không hợp lệ.");
  return { content, filename: `MISA-TEST-${issue.id}.${format.toLowerCase()}`, mime: format === "Pdf" ? "application/pdf" : "application/xml" };
}
