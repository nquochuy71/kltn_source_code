import "server-only";
import { randomUUID } from "node:crypto";
import type { Actor } from "@/lib/actor";
import { buildPolicySubject } from "@/lib/access-policy";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { AppError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { buildAiAccessContext } from "@/modules/ai/permissions";
import { extractMeetingReferenceHints } from "./meeting-minutes-ai";
import { assertGeminiAvailable, getMeetingInvite } from "./meeting-minutes";
import { MeetingContentSchema } from "./meeting-minutes-schema";
import { contextualMeetingHint, prepareMeetingEvidence } from "./meeting-reference-evidence";
import {
  findMeetingContracts, findMeetingCustomers, findMeetingInvoices, meetingReferenceScopes,
  resolveMeetingReference, type MeetingReferenceScopes,
} from "./meeting-reference-lookup";
import {
  MeetingReferenceHintsSchema,
  type MeetingReferenceAnalysisView,
  type MeetingReferenceHint,
  type MeetingReferencePanelData,
  type MeetingReferenceTarget,
} from "./meeting-reference-schema";

type Invite = Awaited<ReturnType<typeof getMeetingInvite>>;
const analysisLeaseMs = 5 * 60_000;
const incompleteAnalysis = "Lần phân tích trước chưa hoàn tất. Bạn có thể thử lại.";

function assertReferenceOwner(invite: Invite) {
  if (!invite.isOwner) throw new ForbiddenError("Chỉ người tạo lời mời có thể thay đổi liên kết trong biên bản.");
}

function referencesStore() {
  if (!prisma.chatMeetingReference) {
    throw new AppError("MEETING_REFERENCE_STORAGE_NOT_READY", "Máy chủ web chưa nạp dữ liệu liên kết mới. Hãy khởi động lại máy chủ web rồi tải lại.", 503);
  }
  return prisma.chatMeetingReference;
}

function analysisStore() {
  if (!prisma.chatMeetingReferenceAnalysis) {
    throw new AppError("MEETING_REFERENCE_STORAGE_NOT_READY", "Máy chủ web chưa nạp dữ liệu gợi ý mới. Hãy khởi động lại máy chủ web rồi tải lại.", 503);
  }
  return prisma.chatMeetingReferenceAnalysis;
}

async function meetingReferenceItems(scopes: MeetingReferenceScopes, targets: MeetingReferenceTarget[]) {
  const ids = (type: MeetingReferenceTarget["type"]) => ({ in: targets.filter((target) => target.type === type).map(({ id }) => id) });
  const [customers, contracts, invoices] = await Promise.all([
    scopes.customer && targets.some(({ type }) => type === "CUSTOMER")
      ? findMeetingCustomers({ AND: [scopes.customer, { id: ids("CUSTOMER"), deletedAt: null }] })
      : [],
    scopes.contract && targets.some(({ type }) => type === "CONTRACT")
      ? findMeetingContracts({ AND: [scopes.contract, { id: ids("CONTRACT") }] })
      : [],
    scopes.invoice && targets.some(({ type }) => type === "INVOICE")
      ? findMeetingInvoices({ AND: [scopes.invoice, { id: ids("INVOICE"), customer: { deletedAt: null } }] })
      : [],
  ]);
  return [...customers, ...contracts, ...invoices];
}

export async function listMeetingReferences(actor: Actor, invite: Invite) {
  const row = await prisma.chatMeetingMinutes.findUnique({ where: { inviteId: invite.id }, select: { approvedAt: true } });
  if (!row || (!row.approvedAt && !invite.isOwner)) return [];
  const [rows, scopes] = await Promise.all([
    referencesStore().findMany({ where: { inviteId: invite.id }, select: { targetId: true, targetType: true }, orderBy: { createdAt: "asc" } }),
    buildPolicySubject(actor.userId).then((subject) => meetingReferenceScopes(subject)),
  ]);
  const targets = rows.flatMap(({ targetId, targetType }): MeetingReferenceTarget[] =>
    targetType === "CUSTOMER" || targetType === "CONTRACT" || targetType === "INVOICE" ? [{ type: targetType, id: targetId }] : [],
  );
  return meetingReferenceItems(scopes, targets);
}

async function requireReferenceAiAccess(actor: Actor) {
  const access = await buildAiAccessContext(actor);
  if (!(["crm", "contracts", "finance"] as const).some((domain) => access.allowedDomains.has(domain))) {
    throw new ForbiddenError("Bạn chưa có quyền dùng AI để tra cứu khách hàng, hợp đồng hoặc hóa đơn.");
  }
  return access;
}

async function resolveStoredSuggestions(
  hints: MeetingReferenceHint[],
  sources: string[],
  scopes: MeetingReferenceScopes,
) {
  const uniqueHints = new Map<string, NonNullable<ReturnType<typeof contextualMeetingHint>>>();
  for (const hint of hints) {
    const contextual = contextualMeetingHint(hint, sources);
    if (contextual) uniqueHints.set(JSON.stringify(contextual), contextual);
  }
  const matches = await Promise.all([...uniqueHints.values()].map((hint) => resolveMeetingReference(hint, scopes)));
  const seen = new Set<string>();
  return matches.flat().filter((result) => {
    const key = `${result.type}:${result.recommendedId ?? prepareMeetingEvidence(result.evidence)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function getMinutesSource(inviteId: string) {
  return prisma.chatMeetingMinutes.findUnique({
    where: { inviteId }, select: { approved: true, draft: true, transcript: true },
  });
}

function meetingSourceText(record: NonNullable<Awaited<ReturnType<typeof getMinutesSource>>>) {
  return Object.values(MeetingContentSchema.parse(record.approved ?? record.draft)).join("\n");
}

async function readMeetingReferenceAnalysis(actor: Actor, invite: Invite): Promise<MeetingReferenceAnalysisView> {
  if (!invite.isOwner) return { status: "unavailable" };
  const record = await analysisStore().findUnique({ where: { inviteId: invite.id } });
  if (!record) return { status: "idle" };
  if (record.status === "RUNNING") {
    return Date.now() - record.updatedAt.getTime() < analysisLeaseMs
      ? { status: "processing" }
      : { status: "failed", message: incompleteAnalysis };
  }
  if (record.status === "FAILED") return { status: "failed", message: record.errorMessage ?? incompleteAnalysis };

  try {
    const access = await requireReferenceAiAccess(actor);
    const source = await getMinutesSource(invite.id);
    const hints = MeetingReferenceHintsSchema.parse(record.hints).mentions;
    const scopes = await meetingReferenceScopes(access, access.allowedDomains);
    // The original analysis can be reused after approval. Check its citations
    // against the current biên bản and resolve ERP rows under current permissions.
    const sources = source ? [prepareMeetingEvidence(meetingSourceText(source)), prepareMeetingEvidence(source.transcript)] : [];
    return { status: "ready", suggestions: await resolveStoredSuggestions(hints, sources, scopes) };
  } catch (error) {
    if (error instanceof ForbiddenError) return { status: "unavailable" };
    throw error;
  }
}

export async function getMeetingReferencePanel(actor: Actor, invite: Invite): Promise<MeetingReferencePanelData> {
  const [items, analysis] = await Promise.all([listMeetingReferences(actor, invite), readMeetingReferenceAnalysis(actor, invite)]);
  return { items, analysis };
}

export async function startMeetingReferenceAnalysis(
  actor: Actor,
  invite: Invite,
  schedule: (task: () => Promise<void>) => void,
): Promise<{ status: "ready" | "processing" }> {
  assertReferenceOwner(invite);
  await requireReferenceAiAccess(actor);
  const store = analysisStore();
  const previous = await store.findUnique({ where: { inviteId: invite.id }, select: { status: true, updatedAt: true } });
  if (previous?.status === "READY") return { status: "ready" };
  const staleAt = new Date(Date.now() - analysisLeaseMs);
  if (previous?.status === "RUNNING" && previous.updatedAt > staleAt) return { status: "processing" };

  const source = await getMinutesSource(invite.id);
  if (!source) throw new NotFoundError("Chưa có nội dung biên bản để tìm hồ sơ.");
  const minutes = meetingSourceText(source);
  await assertGeminiAvailable();

  const runId = randomUUID();
  const data = { runId, status: "RUNNING" as const, errorMessage: null };
  const created = await store.createMany({ data: { inviteId: invite.id, ...data }, skipDuplicates: true });
  const claimed = created.count || (await store.updateMany({
    where: { inviteId: invite.id, OR: [{ status: "FAILED" }, { status: "RUNNING", updatedAt: { lte: staleAt } }] },
    data,
  })).count;
  if (!claimed) {
    const current = await store.findUnique({ where: { inviteId: invite.id }, select: { status: true } });
    return { status: current?.status === "READY" ? "ready" : "processing" };
  }

  schedule(async () => {
    const where = { inviteId: invite.id, runId, status: "RUNNING" as const };
    try {
      assertReferenceOwner(await getMeetingInvite(actor.userId, invite.id));
      await requireReferenceAiAccess(actor);
      const signal = AbortSignal.timeout(190_000);
      const hints = await extractMeetingReferenceHints(minutes, source.transcript, signal);
      assertReferenceOwner(await getMeetingInvite(actor.userId, invite.id));
      await requireReferenceAiAccess(actor);
      signal.throwIfAborted();
      const sources = [prepareMeetingEvidence(minutes), prepareMeetingEvidence(source.transcript)];
      const mentions = hints.filter((hint) => contextualMeetingHint(hint, sources));
      await store.updateMany({ where, data: { status: "READY", hints: { mentions } } });
    } catch (error) {
      const errorMessage = error instanceof AppError ? error.userMessage : "Không thể phân tích hồ sơ liên quan. Hãy thử lại.";
      await store.updateMany({ where, data: { status: "FAILED", errorMessage } });
    }
  });
  return { status: "processing" };
}

export async function writeMeetingReference(actor: Actor, invite: Invite, target: MeetingReferenceTarget, link: boolean) {
  assertReferenceOwner(invite);
  referencesStore();
  const row = await prisma.chatMeetingMinutes.findUnique({ where: { inviteId: invite.id }, select: { inviteId: true } });
  if (!row) throw new NotFoundError("Chưa có nội dung biên bản để liên kết.");
  const scopes = await meetingReferenceScopes(await buildPolicySubject(actor.userId));
  const [allowed] = await meetingReferenceItems(scopes, [target]);
  if (!allowed) throw new NotFoundError("Không tìm thấy hồ sơ trong phạm vi được phép.");

  await prisma.$transaction(async (tx) => {
    const data = { inviteId: invite.id, targetType: target.type, targetId: target.id };
    const changed = link
      ? await tx.chatMeetingReference.createMany({ data, skipDuplicates: true })
      : await tx.chatMeetingReference.deleteMany({ where: data });
    if (changed.count) {
      await audit({
        userId: actor.userId,
        action: link ? "chat.meeting_minutes.reference_linked" : "chat.meeting_minutes.reference_unlinked",
        entityType: "ChatMeetingMinutes",
        entityId: invite.id,
        detail: JSON.stringify({ targetType: target.type, targetId: target.id }),
      }, tx);
    }
  });
  return listMeetingReferences(actor, invite);
}
