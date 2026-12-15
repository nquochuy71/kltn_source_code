import { normalizeAiText } from "@/modules/ai/scope-policy";
import type { MeetingReferenceHint } from "./meeting-reference-schema";

export const INPUT_INVOICE_TERMS = ["hóa đơn đầu vào", "hóa đơn VAT đầu vào", "hóa đơn mua vào", "hóa đơn nhập vào"] as const;

function containsPhrase(text: string, phrase: string) {
  const normalized = words(phrase);
  return normalized.length > 0 && ` ${text} `.includes(` ${normalized} `);
}

function words(value: string) {
  return value.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function prepareMeetingEvidence(value: string) {
  return value.normalize("NFC").toLowerCase().replace(/\s+/gu, " ").trim();
}

function quotedCode(evidence: string, candidate: string | null | undefined) {
  if (!candidate) return null;
  const code = candidate.normalize("NFC").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${code}(?=$|[^\\p{L}\\p{N}])`, "iu").test(evidence.normalize("NFC"))
    ? candidate
    : null;
}

export function contextualMeetingHint(hint: MeetingReferenceHint, sources: string[]) {
  if (!sources.some((source) => quotedCode(source, prepareMeetingEvidence(hint.evidence)))) return null;
  const evidence = words(hint.evidence);
  const literal = (value: string | null | undefined) => value && containsPhrase(evidence, value) ? value : null;
  const context = ` ${normalizeAiText(hint.evidence)} `;
  const inputInvoice = !!hint.inputInvoice || INPUT_INVOICE_TERMS.some((term) => context.includes(` ${normalizeAiText(term)} `));
  const redirectInvoice = inputInvoice && hint.type === "INVOICE";
  return {
    type: redirectInvoice ? "CUSTOMER" as const : hint.type,
    evidence: hint.evidence,
    code: redirectInvoice ? null : quotedCode(hint.evidence, hint.code),
    customerName: literal(hint.customerName),
    customerCode: quotedCode(hint.evidence, hint.customerCode),
    personName: literal(hint.personName?.replace(/^(anh|chị|ông|bà|bạn|cô|chú)\s+/iu, "")),
    serviceName: literal(hint.serviceName),
    inputInvoice,
    period: quotedPeriod(hint.evidence),
  };
}

function quotedPeriod(text: string) {
  const periods = new Set<string>();
  for (const match of text.matchAll(/\b(20\d{2})-(0[1-9]|1[0-2]|Q[1-4])\b/gi)) {
    periods.add(`${match[1]}-${match[2].toUpperCase()}`);
  }
  for (const match of text.matchAll(/(?:tháng|kỳ)\s+(0?[1-9]|1[0-2])\s*(?:[/.-]|năm)\s*(20\d{2})\b/gi)) {
    periods.add(`${match[2]}-${match[1].padStart(2, "0")}`);
  }
  for (const match of text.matchAll(/quý\s+([1-4])\s*(?:[/.-]|năm)\s*(20\d{2})\b/gi)) {
    periods.add(`${match[2]}-Q${match[1]}`);
  }
  return periods.size === 1 ? [...periods][0] : null;
}

export type ContextualMeetingHint = NonNullable<ReturnType<typeof contextualMeetingHint>>;

export function recommendMeetingReference<T extends { id: string }>(candidates: T[], evidenceIds: ReadonlySet<string>) {
  const corroborated = candidates.filter((candidate) => evidenceIds.has(candidate.id));
  return corroborated.length === 1 ? corroborated[0].id : null;
}
