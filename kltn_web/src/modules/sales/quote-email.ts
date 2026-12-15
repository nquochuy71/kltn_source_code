import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { LeadStatus, type Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { audit, auditBestEffort } from "@/lib/audit";
import { serializeAuditDetail } from "@/lib/audit-catalog";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { sendTransactionalEmail } from "@/lib/email/resend";
import { calculateQuoteTotals } from "@/lib/sales/quote-totals";
import { requireLeadAccess } from "./access";
import { exportQuoteDocx } from "./quote-render";
import { validateStatusTransition } from "./actions";

type Actor = { id: string; role: Role };
const leadIdSchema = z.string().trim().min(1).max(191);
const sendSchema = z.object({
  leadId: leadIdSchema,
  requestId: z.uuid(),
  quoteHash: z.string().regex(/^[a-f0-9]{64}$/),
  subject: z.string().trim().min(1).max(255).regex(/^[^\r\n]+$/),
  message: z.string().trim().min(1).max(5000),
}).strict();

async function loadQuote(actor: Actor, leadId: string) {
  await requireLeadAccess(actor.id, actor.role, "sales.quote", leadId);
  const lead = await prisma.lead.findUnique({
    where: { id: leadId, deletedAt: null },
    select: {
      id: true, title: true, companyName: true, contactName: true, contactEmail: true,
      contactPhone: true, taxCode: true, identityCard: true, address: true,
      status: true, updatedAt: true, vatPercent: true, discountPercent: true, paymentTerms: true,
      businessField: true, taxPeriod: true, firstTaxPeriod: true, estimatedDocuments: true, value: true,
      linkedCustomer: { select: { fileCode: true } },
      assignee: { select: { id: true, name: true, email: true } },
      items: { where: { status: { not: "REMOVED" } }, orderBy: { id: "asc" }, select: {
        id: true, serviceName: true, quantity: true, unitPrice: true, amount: true,
        billingType: true, note: true, applicablePeriod: true, scopeIncluded: true,
        scopeExcluded: true, documentVolume: true,
      } },
    },
  });
  if (!lead) throw new NotFoundError("Không tìm thấy cơ hội bán hàng.");
  const email = z.email().safeParse(lead.contactEmail?.trim());
  if (!email.success) throw new ValidationError("Khách hàng chưa có email hợp lệ. Hãy cập nhật email trong tab Thông tin cơ hội rồi lưu trước khi gửi.");
  if (!lead.items.length) throw new ValidationError("Báo giá chưa có dịch vụ. Hãy lưu báo giá trước khi gửi.");
  const quoteHash = createHash("sha256")
    .update(JSON.stringify(lead, (_key, value) => typeof value === "bigint" ? value.toString() : value))
    .digest("hex");
  return { lead, recipient: email.data, quoteHash };
}

function shouldAdvanceToQuoted(status: LeadStatus) {
  return status === LeadStatus.NEW || status === LeadStatus.QUALIFYING;
}

async function checkQuoteStage(leadId: string) {
  const validation = await validateStatusTransition(leadId, LeadStatus.QUOTED);
  if (!validation.success) throw new ValidationError(validation.error || "Cơ hội chưa đủ điều kiện chuyển sang Báo giá.");
}

export async function prepareQuoteEmail(actor: Actor, rawLeadId: unknown) {
  const parsed = leadIdSchema.safeParse(rawLeadId);
  if (!parsed.success) throw new ValidationError("Cơ hội bán hàng không hợp lệ.");
  const { lead, recipient, quoteHash } = await loadQuote(actor, parsed.data);
  await checkQuoteStage(lead.id);
  const { grandTotal } = calculateQuoteTotals(
    lead.items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0),
    Number(lead.discountPercent ?? 0), Number(lead.vatPercent ?? 10),
  );
  return {
    leadId: lead.id, requestId: randomUUID(), quoteHash, recipient,
    subject: `Báo giá dịch vụ - ${lead.companyName || lead.title}`.slice(0, 255).replace(/[\r\n]/g, " "),
    message: `Kính gửi ${lead.contactName || lead.companyName || "Quý khách"},\n\nChúng tôi gửi kèm báo giá dịch vụ để Quý khách xem xét. Vui lòng phản hồi email này nếu cần trao đổi thêm.\n\nTrân trọng.`,
    itemsCount: lead.items.length, grandTotal,
  };
}

export type QuoteEmailPreview = Awaited<ReturnType<typeof prepareQuoteEmail>>;

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]!));

export async function sendQuoteEmail(actor: Actor, rawInput: unknown) {
  const parsed = sendSchema.safeParse(rawInput);
  if (!parsed.success) throw new ValidationError("Tiêu đề hoặc nội dung email không hợp lệ. Tiêu đề tối đa 255 ký tự, nội dung tối đa 5.000 ký tự.");
  const input = parsed.data;
  const snapshot = await loadQuote(actor, input.leadId);
  const assertCurrent = (hash: string) => {
    if (hash !== input.quoteHash) throw new ConflictError("Báo giá hoặc email khách hàng đã thay đổi. Hãy đóng hộp thoại và bấm Gửi báo giá lại để kiểm tra bản mới.");
  };
  assertCurrent(snapshot.quoteHash);
  await checkQuoteStage(input.leadId);

  // Always render persisted values; the client cannot supply recipients or attachments.
  const document = await exportQuoteDocx(actor, input.leadId, undefined, true);
  if (!document.success) throw new ValidationError(document.error);
  const content = Buffer.from(document.base64, "base64");
  if (content.length > 5 * 1024 * 1024) throw new ValidationError("Tệp báo giá vượt quá 5 MB. Hãy kiểm tra lại mẫu báo giá.");
  // Rendering can take time. Recheck scope, recipient and saved quote before delivery.
  assertCurrent((await loadQuote(actor, input.leadId)).quoteHash);

  const attemptId = `quote-email:${input.requestId}`;
  try {
    // The unique audit ID claims this send atomically across tabs/processes, including SMTP.
    // Keep attempts after provider errors: a timeout does not prove the email was not accepted.
    await prisma.auditLog.create({ data: {
      id: attemptId, userId: actor.id, action: "sales.quote.email.requested",
      entityType: "Lead", entityId: input.leadId,
      detail: serializeAuditDetail("sales.quote.email.requested", { meta: {
        recipient: snapshot.recipient, subject: input.subject, requestId: input.requestId,
      } }),
    } });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      throw new ConflictError("Yêu cầu này đã được tiếp nhận. Không gửi lặp lại; hãy kiểm tra email hoặc nhật ký trước khi gửi lần mới.");
    }
    throw error;
  }

  let result;
  try {
    result = await sendTransactionalEmail({
      to: snapshot.recipient, subject: input.subject, text: input.message,
      html: `<div style="white-space:pre-wrap">${escapeHtml(input.message)}</div>`,
      attachments: [{ filename: document.filename, content,
        contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }],
      idempotencyKey: attemptId,
    });
  } catch {
    result = { sent: false, errorCode: "INTERNAL_ERROR" as const };
  }
  await auditBestEffort({
    userId: actor.id, action: result.sent ? "sales.quote.email.sent" : "sales.quote.email.failed",
    entityType: "Lead", entityId: input.leadId,
    detail: { meta: { recipient: snapshot.recipient, subject: input.subject, requestId: input.requestId,
      ...(result.sent ? { providerMessageId: result.providerMessageId ?? "" } : { errorCode: result.errorCode ?? "UNKNOWN" }) } },
  });
  if (!result.sent) {
    if (result.errorCode === "EMAIL_NOT_CONFIGURED") throw new ValidationError("Chưa cấu hình email gửi của công ty. Hãy cấu hình Email hệ thống rồi mở lại hộp thoại để gửi.");
    if (result.errorCode === "VALIDATION_ERROR") throw new ValidationError("Dữ liệu email bị từ chối. Hãy kiểm tra địa chỉ, nội dung và tệp báo giá trước khi gửi lại.");
    throw new ValidationError("Chưa xác nhận được email đã gửi. Hãy kiểm tra nhật ký/dịch vụ email trước khi gửi lần mới để tránh gửi trùng.");
  }
  let warning: string | undefined;
  if (shouldAdvanceToQuoted(snapshot.lead.status)) {
    try {
      warning = await prisma.$transaction(async (tx) => {
        // Advance only the version actually sent. Never overwrite a concurrent stage change.
        const updated = await tx.lead.updateMany({
          where: { id: input.leadId, deletedAt: null, status: snapshot.lead.status, updatedAt: snapshot.lead.updatedAt },
          data: { status: LeadStatus.QUOTED },
        });
        if (updated.count === 1) {
          await audit({ userId: actor.id, action: "lead.updateStatus", entityType: "Lead", entityId: input.leadId,
            detail: `Chuyển trạng thái từ [${snapshot.lead.status}] sang [QUOTED]. Đã gửi báo giá qua email.`,
          }, tx);
          return undefined;
        }
        const current = await tx.lead.findUnique({ where: { id: input.leadId }, select: { status: true } });
        if (!current || shouldAdvanceToQuoted(current.status)) {
          return "Email đã gửi nhưng cơ hội vừa thay đổi nên chưa chuyển sang Báo giá. Hãy tải lại và kiểm tra giai đoạn; không cần gửi lại email.";
        }
        return undefined;
      });
    } catch {
      // Delivery already succeeded. Do not report a send failure or resend on a DB error.
      warning = "Email đã gửi nhưng chưa cập nhật được giai đoạn Báo giá. Hãy tải lại và kiểm tra giai đoạn; không cần gửi lại email.";
    }
    if (warning) await auditBestEffort({ userId: actor.id, action: "sales.quote.email.stage_update_failed",
      entityType: "Lead", entityId: input.leadId, detail: { meta: { requestId: input.requestId } } });
  }
  return { recipient: snapshot.recipient, warning };
}
