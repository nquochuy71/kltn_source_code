import "server-only";
import type { Prisma } from "@prisma/client";
import type { PolicySubject } from "@/lib/access-policy";
import { getContractScopeWhere, getInvoiceScopeWhere, getTaskScopeWhere } from "@/lib/access-scope";
import { prisma } from "@/lib/db";
import { getCustomerScopeWhere } from "@/lib/rbac";
import { normalizeAiText } from "@/modules/ai/scope-policy";
import { INPUT_INVOICE_TERMS, recommendMeetingReference, type ContextualMeetingHint } from "./meeting-reference-evidence";
import type { MeetingReferenceItem, MeetingReferenceSuggestion } from "./meeting-reference-schema";

type Domain = "crm" | "contracts" | "finance" | "tasks";
const matchLimit = 20;
const insensitive = "insensitive" as const;
const equals = (value: string) => ({ equals: value, mode: insensitive });
const contains = (value: string) => ({ contains: value, mode: insensitive });
const detail = (...values: (string | null | undefined)[]) => values.filter(Boolean).join(" · ") || null;

export async function meetingReferenceScopes(subject: PolicySubject, aiDomains?: ReadonlySet<string>) {
  const permitted = (domain: Domain) =>
    (subject.role === "CEO" || subject.permissions.has(`${domain}.view`)) && (!aiDomains || aiDomains.has(domain));
  const [customer, contract, invoice, task] = await Promise.all([
    permitted("crm") ? getCustomerScopeWhere(subject) : null,
    permitted("contracts") ? getContractScopeWhere(subject) : null,
    permitted("finance") ? getInvoiceScopeWhere(subject) : null,
    permitted("tasks") ? getTaskScopeWhere(subject) : null,
  ]);
  return { customer, contract, invoice, task };
}

export type MeetingReferenceScopes = Awaited<ReturnType<typeof meetingReferenceScopes>>;

export async function findMeetingCustomers(where: Prisma.CustomerWhereInput, take?: number): Promise<MeetingReferenceItem[]> {
  const rows = await prisma.customer.findMany({
    where, take, orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, name: true, taxCode: true, fileCode: true },
  });
  return rows.map(({ id, name, taxCode, fileCode }) => ({
    id, type: "CUSTOMER", title: name,
    detail: detail(taxCode && `MST ${taxCode}`, fileCode),
    href: `/customers/${encodeURIComponent(id)}`,
  }));
}

export async function findMeetingContracts(where: Prisma.ContractWhereInput, take?: number): Promise<MeetingReferenceItem[]> {
  const rows = await prisma.contract.findMany({
    where, take, orderBy: [{ contractCode: "asc" }, { id: "asc" }],
    select: { id: true, contractCode: true, docType: true, serviceType: true, customer: { select: { name: true } } },
  });
  return rows.map(({ id, contractCode, docType, serviceType, customer }) => ({
    id, type: "CONTRACT", title: contractCode || (docType === "PHU_LUC" ? "Phụ lục hợp đồng" : "Hợp đồng"),
    detail: detail(customer.name, serviceType), href: `/contracts/${encodeURIComponent(id)}`,
  }));
}

export async function findMeetingInvoices(where: Prisma.InvoiceWhereInput, take?: number): Promise<MeetingReferenceItem[]> {
  const rows = await prisma.invoice.findMany({
    where, take, orderBy: [{ number: "asc" }, { id: "asc" }],
    select: {
      id: true, number: true, period: true, referenceCode: true, customer: { select: { name: true } },
      misaIssue: { select: { invoiceNo: true } }, vatDemo: { select: { number: true } },
    },
  });
  return rows.map(({ id, number, period, referenceCode, customer, misaIssue, vatDemo }) => ({
    id, type: "INVOICE", title: misaIssue?.invoiceNo || vatDemo?.number || number || referenceCode || "Hóa đơn dịch vụ",
    detail: detail(customer.name, period), href: `/finance/invoices/${encodeURIComponent(id)}`,
  }));
}

function customerCodeScope(code: string): Prisma.CustomerWhereInput {
  return { OR: [{ taxCode: equals(code) }, { fileCode: equals(code) }, { referenceCode: equals(code) }] };
}

function personIdentity(person: string) {
  const options: Prisma.StringFilter[] = [
    equals(person), { startsWith: `${person} `, mode: insensitive },
    { endsWith: ` ${person}`, mode: insensitive }, contains(` ${person} `),
  ];
  const names = options.map((name) => ({ name }));
  const contacts: Prisma.CustomerWhereInput = { OR: [
    { OR: names }, { OR: options.map((legalRepName) => ({ legalRepName })) },
    { contacts: { some: { deletedAt: null, OR: names } } },
  ] };
  const staff = { active: true, deletedAt: null, OR: names };
  const assignment: Prisma.TaskWhereInput = { OR: [{ assignee: staff }, { executor: staff }] };
  return { contacts, assignment };
}

function customerIdentity(hint: ContextualMeetingHint, taskScope: Prisma.TaskWhereInput | null): Prisma.CustomerWhereInput | null {
  const code = hint.customerCode || (hint.type === "CUSTOMER" && hint.code);
  if (code) return hint.customerName
    ? { AND: [customerCodeScope(code), { name: contains(hint.customerName) }] }
    : customerCodeScope(code);
  if (hint.customerName) return { name: contains(hint.customerName) };
  if (!hint.personName) return null;
  const { contacts, assignment } = personIdentity(hint.personName);
  if (taskScope) {
    return { OR: [contacts, { tasks: { some: {
      AND: [taskScope, assignment, ...(hint.period ? [{ period: hint.period }] : [])],
    } } }] };
  }
  return contacts;
}

async function customersWaitingForInputInvoices(
  customers: MeetingReferenceItem[],
  hint: ContextualMeetingHint,
  scope: Prisma.TaskWhereInput,
) {
  const terms = INPUT_INVOICE_TERMS.map(contains);
  const person = hint.personName && !hint.customerName ? personIdentity(hint.personName) : null;
  const matches = await prisma.task.findMany({
    where: { AND: [scope, {
      customerId: { in: customers.map(({ id }) => id) },
      status: "WAITING_DOCS",
      ...(hint.period && { period: hint.period }),
      AND: [
        { OR: [
          ...terms.map((waitNote) => ({ waitNote })),
          { checklist: { some: { done: false, OR: terms.map((title) => ({ title })) } } },
        ] },
        ...(person ? [{ OR: [{ customer: person.contacts }, person.assignment] }] : []),
      ],
    }] },
    distinct: ["customerId"],
    select: { customerId: true },
  });
  return new Set(matches.flatMap(({ customerId }) => customerId ? [customerId] : []));
}

function suggestion(
  hint: ContextualMeetingHint,
  candidates: MeetingReferenceItem[],
  evidence: ReadonlySet<string>,
  matchReason: string,
): MeetingReferenceSuggestion {
  const recommendedId = candidates.length > matchLimit ? null : recommendMeetingReference(candidates, evidence);
  const ordered = recommendedId
    ? [...candidates.filter(({ id }) => id === recommendedId), ...candidates.filter(({ id }) => id !== recommendedId)]
    : candidates;
  return {
    type: hint.type,
    evidence: hint.evidence,
    candidates: ordered.slice(0, 6),
    recommendedId,
    reason: recommendedId ? matchReason : candidates.length
      ? "Chưa đủ căn cứ để chọn một hồ sơ. Hãy đối chiếu danh sách trước khi liên kết."
      : hint.type === "CUSTOMER" && hint.inputInvoice
        ? "Chưa xác định được khách hàng. Hóa đơn đầu vào không được đối chiếu với hóa đơn dịch vụ."
        : "Chưa tìm được hồ sơ phù hợp trong phạm vi có thể xem.",
  };
}

export async function resolveMeetingReference(hint: ContextualMeetingHint, scopes: MeetingReferenceScopes) {
  const party = customerIdentity(hint, scopes.task);
  const take = matchLimit + 1;
  if (hint.type === "CUSTOMER") {
    if (!scopes.customer) return [];
    const rows = party ? await findMeetingCustomers({ AND: [scopes.customer, { deletedAt: null }, party] }, take) : [];
    const codeMatched = !!(hint.customerCode || hint.code);
    const exact = new Set(rows.filter(({ title }) => codeMatched
      || (hint.customerName && normalizeAiText(title) === normalizeAiText(hint.customerName))).map(({ id }) => id));
    if (!codeMatched && rows.length && rows.length <= matchLimit && hint.inputInvoice && scopes.task && exact.size !== 1) {
      const waiting = await customersWaitingForInputInvoices(rows, hint, scopes.task);
      if (waiting.size) {
        const corroborated = exact.size > 1 ? new Set([...waiting].filter((id) => exact.has(id))) : waiting;
        return [suggestion(hint, rows, corroborated, "Hồ sơ khớp ngữ cảnh và có việc đang Chờ hồ sơ ghi rõ hóa đơn đầu vào.")];
      }
    }
    return [suggestion(hint, rows, exact, codeMatched ? "Khớp mã hồ sơ hoặc mã số thuế trong đoạn trích." : "Khớp tên khách hàng trong đoạn trích.")];
  }

  let result: MeetingReferenceSuggestion;
  if (hint.type === "CONTRACT") {
    if (!scopes.contract) return [];
    const service = hint.serviceName ? contains(hint.serviceName) : null;
    const rows = hint.code || party ? await findMeetingContracts({ AND: [
      scopes.contract,
      ...(hint.code ? [{ contractCode: equals(hint.code) }] : []),
      ...(party ? [{ customer: party }] : []),
      ...(service && !hint.code ? [{ OR: [{ serviceType: service }, { items: { some: { name: service } } }] }] : []),
    ] }, take) : [];
    result = suggestion(hint, rows, new Set(hint.code || (party && service) ? rows.map(({ id }) => id) : []), hint.code
      ? "Khớp số hợp đồng trong đoạn trích."
      : "Chỉ có một hợp đồng khớp khách hàng và dịch vụ trong đoạn trích.");
  } else {
    if (!scopes.invoice) return [];
    const rows = hint.code || (party && hint.period) ? await findMeetingInvoices({ AND: [
      scopes.invoice, { customer: { deletedAt: null } },
      ...(hint.code ? [{ OR: [
        { number: equals(hint.code) }, { referenceCode: equals(hint.code) },
        { misaIssue: { invoiceNo: equals(hint.code) } }, { vatDemo: { number: equals(hint.code) } },
      ] }] : []),
      ...(hint.period ? [{ period: hint.period }] : []),
      ...(party ? [{ customer: party }] : []),
    ] }, take) : [];
    result = suggestion(hint, rows, new Set(rows.map(({ id }) => id)), hint.code
      ? "Khớp số hoặc mã hóa đơn trong đoạn trích."
      : "Chỉ có một hóa đơn dịch vụ khớp khách hàng và kỳ nêu trong đoạn trích.");
  }

  if (!result.recommendedId || !scopes.customer) return [result];
  const relation = hint.type === "CONTRACT"
    ? { contracts: { some: { id: result.recommendedId } } }
    : { invoices: { some: { id: result.recommendedId } } };
  const customers = await findMeetingCustomers({ AND: [scopes.customer, { deletedAt: null }, relation] }, 1);
  const customer = customers[0];
  return customer ? [result, suggestion(
    { ...hint, type: "CUSTOMER" }, customers, new Set([customer.id]), "Khách hàng đứng tên hồ sơ vừa đối chiếu.",
  )] : [result];
}
