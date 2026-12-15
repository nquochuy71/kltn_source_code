import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  customers: vi.fn(),
  contracts: vi.fn(),
  invoices: vi.fn(),
  tasks: vi.fn(),
  minutes: vi.fn(),
  references: vi.fn(),
  createMany: vi.fn(),
  remove: vi.fn(),
  subject: vi.fn(),
  audit: vi.fn(),
  analysis: vi.fn(),
  createAnalysis: vi.fn(),
  updateAnalysis: vi.fn(),
  extract: vi.fn(),
  aiAccess: vi.fn(),
  getInvite: vi.fn(),
  geminiAvailable: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  prisma: {
    customer: { findMany: mocks.customers },
    contract: { findMany: mocks.contracts },
    invoice: { findMany: mocks.invoices },
    task: { findMany: mocks.tasks },
    chatMeetingMinutes: { findUnique: mocks.minutes },
    chatMeetingReference: { findMany: mocks.references },
    chatMeetingReferenceAnalysis: { findUnique: mocks.analysis, createMany: mocks.createAnalysis, updateMany: mocks.updateAnalysis },
    $transaction: (callback: (tx: unknown) => unknown) => callback({
      chatMeetingReference: { createMany: mocks.createMany, deleteMany: mocks.remove },
    }),
  },
}));
vi.mock("@/lib/rbac", () => ({ getCustomerScopeWhere: vi.fn().mockResolvedValue({ deletedAt: null }) }));
vi.mock("@/lib/access-scope", () => ({
  getContractScopeWhere: vi.fn(),
  getInvoiceScopeWhere: vi.fn(),
  getTaskScopeWhere: vi.fn(),
}));
vi.mock("@/lib/access-policy", () => ({ buildPolicySubject: mocks.subject }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/modules/ai/permissions", () => ({ buildAiAccessContext: mocks.aiAccess }));
vi.mock("../meeting-minutes-ai", () => ({ extractMeetingReferenceHints: mocks.extract }));
vi.mock("../meeting-minutes", () => ({ getMeetingInvite: mocks.getInvite, assertGeminiAvailable: mocks.geminiAvailable }));

import { contextualMeetingHint, prepareMeetingEvidence } from "../meeting-reference-evidence";
import { resolveMeetingReference } from "../meeting-reference-lookup";
import { getMeetingReferencePanel, listMeetingReferences, startMeetingReferenceAnalysis, writeMeetingReference } from "../meeting-references";

const quote = "Anh Khoa còn thiếu hóa đơn nhập vào tháng 11/2026.";
const hint = () => contextualMeetingHint({ type: "INVOICE", evidence: quote, personName: "anh Khoa", code: "0007" }, [prepareMeetingEvidence(quote)])!;
const scopes = { customer: { deletedAt: null }, contract: null, invoice: {}, task: { executorId: "owner" } };
const companyRows = [1, 2, 3, 4].map((number) => ({ id: `c${number}`, name: `Công ty ${number}`, taxCode: null, fileCode: null }));
const actor = { userId: "owner", role: "ACCOUNTANT" as const, roles: [] };
const ownerInvite = { id: "meeting", isOwner: true };
const content = { discussion: quote, decisions: "", actionItems: "", openIssues: "" };
const extractedHint = { type: "CUSTOMER", evidence: quote, personName: "Khoa" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.customers.mockResolvedValue(companyRows);
  mocks.minutes.mockResolvedValue({ approvedAt: null, inviteId: "meeting" });
  mocks.references.mockResolvedValue([{ targetType: "CUSTOMER", targetId: "c1" }]);
  mocks.subject.mockResolvedValue({ ...actor, permissions: new Set<string>() });
  mocks.analysis.mockResolvedValue(null);
  mocks.aiAccess.mockResolvedValue({ ...actor, permissions: new Set(["crm.view"]), allowedDomains: new Set(["crm"]) });
  mocks.getInvite.mockResolvedValue(ownerInvite);
});

describe("saved meeting reference suggestions", () => {
  it("schedules one analysis for concurrent starts and saves hints after the request returns", async () => {
    const tasks: Array<() => Promise<void>> = [];
    const schedule = (task: () => Promise<void>) => { tasks.push(task); };
    mocks.minutes.mockResolvedValue({ draft: content, approved: null, transcript: quote });
    mocks.createAnalysis.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    mocks.updateAnalysis.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
    mocks.extract.mockResolvedValueOnce([extractedHint]);

    expect(await Promise.all([
      startMeetingReferenceAnalysis(actor, ownerInvite, schedule),
      startMeetingReferenceAnalysis(actor, ownerInvite, schedule),
    ])).toEqual([{ status: "processing" }, { status: "processing" }]);
    expect(tasks).toHaveLength(1);
    expect(mocks.extract).not.toHaveBeenCalled();

    await tasks[0]();

    expect(mocks.extract).toHaveBeenCalledTimes(1);
    expect(mocks.updateAnalysis).toHaveBeenLastCalledWith({
      where: { inviteId: "meeting", runId: expect.any(String), status: "RUNNING" },
      data: { status: "READY", hints: { mentions: [extractedHint] } },
    });
  });

  it("restores saved suggestions after reopening and approving without using Gemini again", async () => {
    mocks.minutes.mockResolvedValue({ approvedAt: null, approved: null, draft: content, transcript: quote });
    mocks.analysis.mockResolvedValue({ status: "READY", hints: { mentions: [extractedHint] } });
    const initial = await getMeetingReferencePanel(actor, ownerInvite);
    expect(initial.analysis).toMatchObject({ status: "ready", suggestions: [{ evidence: quote }] });

    mocks.minutes.mockResolvedValue({
      approvedAt: new Date(), approved: { ...content, discussion: "Chờ bổ sung chứng từ." }, draft: content, transcript: quote,
    });
    expect((await getMeetingReferencePanel(actor, ownerInvite)).analysis).toEqual(initial.analysis);
    const schedule = vi.fn();
    expect(await startMeetingReferenceAnalysis(actor, ownerInvite, schedule)).toEqual({ status: "ready" });
    expect(mocks.geminiAvailable).not.toHaveBeenCalled();
    expect(mocks.extract).not.toHaveBeenCalled();
    expect(schedule).not.toHaveBeenCalled();
  });

  it("caches an empty result and keeps unconfirmed suggestions private", async () => {
    mocks.minutes.mockResolvedValue({ approvedAt: new Date(), approved: content, draft: content, transcript: quote });
    mocks.analysis.mockResolvedValue({ status: "READY", hints: { mentions: [] } });
    expect((await getMeetingReferencePanel(actor, ownerInvite)).analysis).toEqual({ status: "ready", suggestions: [] });
    mocks.analysis.mockClear();
    expect((await getMeetingReferencePanel(actor, { id: "meeting", isOwner: false })).analysis).toEqual({ status: "unavailable" });
    expect(mocks.analysis).not.toHaveBeenCalled();
    mocks.aiAccess.mockResolvedValueOnce({ ...actor, permissions: new Set(), allowedDomains: new Set() });
    expect((await getMeetingReferencePanel(actor, ownerInvite)).analysis).toEqual({ status: "unavailable" });
  });

  it("lets an interrupted background analysis be retried after its lease expires", async () => {
    const expired = new Date(Date.now() - 6 * 60_000);
    mocks.analysis.mockResolvedValue({ status: "RUNNING", updatedAt: expired });
    mocks.minutes.mockResolvedValue({ approvedAt: null, approved: null, draft: content, transcript: quote });
    mocks.createAnalysis.mockResolvedValueOnce({ count: 0 });
    mocks.updateAnalysis.mockResolvedValueOnce({ count: 1 });
    const schedule = vi.fn();

    expect((await getMeetingReferencePanel(actor, ownerInvite)).analysis.status).toBe("failed");
    expect(await startMeetingReferenceAnalysis(actor, ownerInvite, schedule)).toEqual({ status: "processing" });
    expect(schedule).toHaveBeenCalledOnce();
  });
});

describe("ERP references suggested from meeting minutes", () => {
  it("uses the exact evidence, preserves the quoted period, and never treats purchases as service invoices", () => {
    expect(hint()).toMatchObject({ type: "CUSTOMER", inputInvoice: true, personName: "Khoa", code: null, period: "2026-11" });
    expect(contextualMeetingHint({
      type: "CUSTOMER", evidence: "Công ty Khánh Phát", customerName: "Công ty Khánh Phát",
    }, [prepareMeetingEvidence("Công ty Khanh Phát")])).toBeNull();
    expect(contextualMeetingHint({
      type: "CONTRACT", evidence: "Đối chiếu hợp đồng HD/007.", code: "HD-007",
    }, [prepareMeetingEvidence("Đối chiếu hợp đồng HD/007.")])?.code).toBeNull();
    expect(contextualMeetingHint({
      type: "CONTRACT", evidence: "Đối chiếu hợp đồng HD-007.", code: "HD-007",
    }, [prepareMeetingEvidence("Đối chiếu hợp đồng HD/007.")])).toBeNull();
  });

  it("recommends the one corroborated customer among four same-name candidates, within the task and period scope", async () => {
    mocks.tasks.mockResolvedValue([{ customerId: "c3" }]);
    const [result] = await resolveMeetingReference(hint(), scopes);

    expect(result.recommendedId).toBe("c3");
    expect(result.candidates.map(({ id }) => id)).toEqual(["c3", "c1", "c2", "c4"]);
    expect(mocks.invoices).not.toHaveBeenCalled();
    expect(mocks.tasks).toHaveBeenCalledWith(expect.objectContaining({
      where: { AND: [{ executorId: "owner" }, expect.objectContaining({ period: "2026-11", status: "WAITING_DOCS" })] },
    }));
  });

  it("requests a choice when several customers have the same evidence or the user cannot see tasks", async () => {
    mocks.tasks.mockResolvedValue([{ customerId: "c2" }, { customerId: "c3" }]);
    expect((await resolveMeetingReference(hint(), scopes))[0].recommendedId).toBeNull();
    expect((await resolveMeetingReference(hint(), { ...scopes, task: null }))[0].recommendedId).toBeNull();
    expect(mocks.tasks).toHaveBeenCalledTimes(1);
  });

  it("can suggest a contract by exact code and the party on the matched contract", async () => {
    const source = "Kiểm tra hợp đồng CT-09 trong tuần này.";
    const contractHint = contextualMeetingHint({
      type: "CONTRACT", evidence: source, code: "CT-09",
    }, [prepareMeetingEvidence(source)])!;
    mocks.contracts.mockResolvedValue([{ id: "ct9", contractCode: "CT-09", customer: { name: "Công ty 1" } }]);
    mocks.customers.mockResolvedValueOnce([companyRows[0]]);
    const matches = await resolveMeetingReference(contractHint, { ...scopes, contract: { deletedAt: null } });
    expect(matches.map(({ type, recommendedId }) => [type, recommendedId])).toEqual([["CONTRACT", "ct9"], ["CUSTOMER", "c1"]]);
    expect(mocks.contracts).toHaveBeenCalledWith(expect.objectContaining({
      where: { AND: [{ deletedAt: null }, { contractCode: { equals: "CT-09", mode: "insensitive" } }] },
    }));
  });

  it("hides draft links from peers and checks current ERP permissions before exposing or creating links", async () => {
    const invite = { id: "meeting", isOwner: false };
    expect(await listMeetingReferences(actor, invite)).toEqual([]);
    expect(mocks.references).not.toHaveBeenCalled();
    mocks.minutes.mockResolvedValue({ approvedAt: new Date(), inviteId: "meeting" });
    expect(await listMeetingReferences(actor, invite)).toEqual([]);
    expect(mocks.customers).not.toHaveBeenCalled();
    await expect(writeMeetingReference(actor, { ...invite, isOwner: true }, { type: "CUSTOMER", id: "c1" }, true))
      .rejects.toMatchObject({ httpStatus: 404 });
    expect(mocks.createMany).not.toHaveBeenCalled();
  });

  it("narrows invoice numbers with the quoted customer code and billing period", async () => {
    const source = "Chốt hóa đơn phí dịch vụ 0007 của khách MST 0312345678 kỳ 2026-11.";
    const invoiceHint = contextualMeetingHint({
      type: "INVOICE", evidence: source, code: "0007", customerCode: "0312345678",
    }, [prepareMeetingEvidence(source)])!;
    mocks.invoices.mockResolvedValue([{ id: "i7", number: "0007", period: "2026-11", customer: { name: "Công ty 1" } }]);
    mocks.customers.mockResolvedValueOnce([companyRows[0]]);
    const matches = await resolveMeetingReference(invoiceHint, scopes);
    expect(matches[0]).toMatchObject({ type: "INVOICE", recommendedId: "i7" });
    expect(mocks.invoices).toHaveBeenCalledWith(expect.objectContaining({
      where: { AND: expect.arrayContaining([
        { period: "2026-11" },
        { customer: { OR: expect.arrayContaining([{ taxCode: { equals: "0312345678", mode: "insensitive" } }]) } },
      ]) },
    }));
  });
});
