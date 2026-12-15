import type { TaskStatus } from "@prisma/client";
import { deriveParentStatus, computeGateDone, phaseGateLocked, isStepComplete } from "./parent-status";

export type StepLite = {
  phase: number | null;
  status: string;
  templateCode: string | null;
  templateId?: string | null;
  isGate?: boolean;
  requiresReview?: boolean;
  startedAt: Date | null;
};

export type PhaseSummary = {
  phase: number;
  done: number;
  total: number;
  dot: TaskStatus | "LOCKED";
  lines: string[];
};


/// Gộp mã việc: <= 2 -> liệt kê; > 2 -> 2 mã đầu + "+N việc"
export function mergeCodes(codes: string[]): string {
  if (codes.length <= 2) return codes.join(", ");
  return `${codes[0]}, ${codes[1]} +${codes.length - 2} việc`;
}

/// Tóm tắt tiến độ 3 giai đoạn (GĐ1, GĐ2, GĐ3) cho công việc chính
export function phaseSummaries(
  steps: StepLite[],
  gateTemplateIds: Set<string> = new Set()
): PhaseSummary[] {
  const gateDone = computeGateDone(
    steps.map((s) => ({
      phase: s.phase,
      templateId: s.templateId ?? null,
      isGate: s.isGate,
      requiresReview: s.requiresReview,
      status: s.status,
    })),
    gateTemplateIds
  );

  const out: PhaseSummary[] = [];
  const distinctPhases = [...new Set(steps.map((s) => s.phase ?? 1))].sort((a, b) => a - b);
  const targetPhases = distinctPhases.length ? distinctPhases : [1, 2, 3];
  for (const phase of targetPhases) {
    const ps = steps.filter((s) => (s.phase ?? 1) === phase);
    if (!ps.length) continue;
    const total = ps.length;
    const done = ps.filter(isStepComplete).length;
    const locked = phaseGateLocked(phase, gateDone);
    const hasActive = ps.some(
      (s) => s.status === "IN_PROGRESS" || s.status === "WAITING_DOCS" || s.status === "STUCK" || s.status === "REVIEW" || (s.status === "DONE" && s.requiresReview)
    );
    const derived = deriveParentStatus(ps.map((s) => ({ phase, status: s.status, requiresReview: s.requiresReview }))) ?? "TODO";

    const dot: TaskStatus | "LOCKED" =
      done === total
        ? derived
        : locked && !hasActive
        ? "LOCKED"
        : !hasActive && done === 0
        ? "TODO"
        : derived;

    const lines: string[] = [];
    if (done === total) {
      lines.push("Hoàn thành");
    } else if (locked && !hasActive) {
      lines.push("Đang khóa");
    } else {
      const inprog = ps
        .filter((s) => s.status === "IN_PROGRESS")
        .sort((a, b) => (b.startedAt?.getTime() ?? 0) - (a.startedAt?.getTime() ?? 0));
      if (inprog[0]?.templateCode) lines.push(`Đang làm (${inprog[0].templateCode})`);
      const wait = ps
        .filter((s) => s.status === "WAITING_DOCS")
        .map((s) => s.templateCode)
        .filter((c): c is string => !!c);
      if (wait.length) lines.push(`Chờ tài liệu (${mergeCodes(wait)})`);
      const stuck = ps
        .filter((s) => s.status === "STUCK")
        .map((s) => s.templateCode)
        .filter((c): c is string => !!c);
      if (stuck.length) lines.push(`Vướng mắc (${mergeCodes(stuck)})`);
      const review = ps
        .filter((s) => s.status === "REVIEW")
        .map((s) => s.templateCode)
        .filter((c): c is string => !!c);
      if (review.length) lines.push(`Chờ duyệt (${mergeCodes(review)})`);
      const pending = ps.filter(s => s.status === "DONE" && s.requiresReview).map(s => s.templateCode).filter((code): code is string => !!code);
      if (pending.length) lines.push(`Chờ nộp QC (${mergeCodes(pending)})`);
      if (!lines.length) lines.push(done > 0 ? "Đang làm" : "Chưa bắt đầu");
    }
    out.push({ phase, done, total, dot, lines });
  }
  return out;
}
