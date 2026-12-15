/**
 * Hàm thuần (pure) — tính toán trạng thái Gate & Parent từ danh sách bước con.
 * Không phụ thuộc Prisma, dễ kiểm thử độc lập.
 */
import type { TaskStatus } from "@prisma/client";

// ─── Gate Done Map ────────────────────────────────────────────────────────────

/**
 * Tính map `gateDone[stageOrder] = true` nếu bước CỬA KHÓA (isGate) của giai đoạn đó đã DONE/SUBMITTED.
 * Giai đoạn không có cửa khóa ⇒ vắng key ⇒ coi như mở (không chặn).
 */
export function computeGateDone(
  steps: { phase: number | null; templateId: string | null; isGate?: boolean; requiresReview?: boolean; status: string }[],
  gateTemplateIds: Set<string>
): Record<number, boolean> {
  const out: Record<number, boolean> = {};
  for (const s of steps) {
    const isGate = Boolean(s.isGate || (s.templateId ? gateTemplateIds.has(s.templateId) : false));
    if (isGate) {
      const ph = s.phase ?? 0;
      const isDone = isStepComplete(s);
      out[ph] = (out[ph] === undefined) ? isDone : (out[ph] && isDone);
    }
  }
  return out;
}

// ─── Phase Gate Lock ──────────────────────────────────────────────────────────

/**
 * Bước ở `phase` có bị cửa khóa chặn không?
 *
 * Nguyên tắc tuần tự chuẩn SOP (Stage-Gate Pipeline):
 * - Giai đoạn 0 hoặc 1 (khởi đầu): không bao giờ bị chặn.
 * - Giai đoạn P > 1:
 *   + Nếu giai đoạn P cấu hình TẮT đòi hỏi Gate GĐ trước (enforcePrevGate === false) => mở tự do.
 *   + Mặc định: kiểm tra toàn bộ các giai đoạn tiền nhiệm từ 1 đến (P-1).
 *     Nếu có BẤT KỲ giai đoạn nào tiền nhiệm có cửa khóa chưa hoàn thành (gateDone[i] === false) => CHẶN.
 *     (Tránh việc GĐ1 chưa xong cửa khóa nhưng GĐ3 lại mở vì GĐ2 không có cửa khóa).
 */
export function phaseGateLocked(
  phase: number | null | undefined,
  gateDone: Record<number, boolean>,
  stageEnforceGate?: Record<number, boolean>
): boolean {
  const p = phase ?? 0;
  if (p <= 1) return false;

  // Nếu giai đoạn P cấu hình TẮT đòi hỏi Gate GĐ trước (enforcePrevGate === false) => mở tự do
  if (stageEnforceGate && stageEnforceGate[p] === false) {
    return false;
  }

  // Kiểm tra toàn bộ các giai đoạn tiền nhiệm từ 1 đến p - 1
  for (let i = 1; i < p; i++) {
    if (gateDone[i] === false) {
      return true;
    }
  }

  return false;
}

// ─── Parent Status Derivation ─────────────────────────────────────────────────

/**
 * Suy trạng thái "công việc cha" từ danh sách bước con.
 *
 * Thứ tự ưu tiên:
 * STUCK > WAITING_DOCS > REVIEW > IN_PROGRESS/chờ nộp QC > TODO > DONE.
 * Chỉ coi bước cần QC là hoàn tất sau SUBMITTED. Không suy ra bàn giao khách.
 */
export function isStepComplete(step: { status: string; requiresReview?: boolean }): boolean {
  return step.status === "SUBMITTED" || step.status === "DELIVERED" || (step.status === "DONE" && !step.requiresReview);
}

export function findAdHocBlockingStep<T extends { phase: number | null; status: string; isGate?: boolean; requiresReview?: boolean }>(
  phase: number,
  steps: T[],
): T | undefined {
  return steps.filter(step => step.isGate && (step.phase ?? 0) < phase && !isStepComplete(step))
    .sort((a, b) => (a.phase ?? 0) - (b.phase ?? 0))[0];
}

export function isAdHocStepLocked(phase: number, steps: Parameters<typeof findAdHocBlockingStep>[1]): boolean {
  return Boolean(findAdHocBlockingStep(phase, steps));
}

export function deriveParentStatus(
  children: { phase: number | null; status: string; requiresReview?: boolean; revertPending?: boolean }[]
): TaskStatus | null {
  if (!children.length) return null;
  if (children.some(c => c.status === "STUCK")) return "STUCK";
  if (children.some(c => c.revertPending && c.status === "TODO")) return "IN_PROGRESS";
  if (children.some(c => c.status === "WAITING_DOCS")) return "WAITING_DOCS";
  if (children.some(c => c.status === "REVIEW")) return "REVIEW";
  if (children.some(c => c.status === "IN_PROGRESS" || (c.status === "DONE" && c.requiresReview))) return "IN_PROGRESS";
  if (children.some(c => c.status === "TODO")) return "TODO";
  return children.every(isStepComplete) ? "DONE" : "IN_PROGRESS";
}
