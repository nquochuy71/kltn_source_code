import { z } from "zod";

export const MeetingReferenceTypeSchema = z.enum(["CUSTOMER", "CONTRACT", "INVOICE"]);
const optionalHint = z.string().trim().max(160).nullable().optional();

export const MeetingReferenceHintSchema = z.object({
  type: MeetingReferenceTypeSchema,
  evidence: z.string().trim().min(3).max(600),
  code: optionalHint,
  customerName: optionalHint,
  customerCode: optionalHint,
  personName: optionalHint,
  serviceName: optionalHint,
  inputInvoice: z.boolean().optional(),
});

export const MeetingReferenceHintsSchema = z.object({
  mentions: z.array(MeetingReferenceHintSchema).max(8),
});

export const MeetingReferenceTargetSchema = z.object({
  type: MeetingReferenceTypeSchema,
  id: z.string().trim().min(1).max(191),
}).strict();

export const MeetingReferenceCommandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("suggest") }).strict(),
  z.object({ action: z.literal("link"), target: MeetingReferenceTargetSchema }).strict(),
  z.object({ action: z.literal("unlink"), target: MeetingReferenceTargetSchema }).strict(),
]);

export type MeetingReferenceHint = z.infer<typeof MeetingReferenceHintSchema>;
export type MeetingReferenceType = z.infer<typeof MeetingReferenceTypeSchema>;
export type MeetingReferenceTarget = z.infer<typeof MeetingReferenceTargetSchema>;

export const MEETING_REFERENCE_LABELS = {
  CUSTOMER: "Khách hàng",
  CONTRACT: "Hợp đồng",
  INVOICE: "Hóa đơn",
} as const;

export type MeetingReferenceItem = MeetingReferenceTarget & {
  title: string;
  detail: string | null;
  href: string;
};

export type MeetingReferenceSuggestion = {
  type: MeetingReferenceType;
  evidence: string;
  candidates: MeetingReferenceItem[];
  recommendedId: string | null;
  reason: string;
};

export type MeetingReferenceAnalysisView =
  | { status: "idle" | "processing" | "unavailable" }
  | { status: "failed"; message: string }
  | { status: "ready"; suggestions: MeetingReferenceSuggestion[] };

export type MeetingReferencePanelData = {
  items: MeetingReferenceItem[];
  analysis: MeetingReferenceAnalysisView;
};
