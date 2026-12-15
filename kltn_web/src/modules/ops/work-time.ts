/**
 * Mô-đun tính giờ làm việc thực tế và cơ chế trần giờ (Labor Hour Tracking & Capping).
 * Chuẩn hóa theo ERP DHP (dhco).
 */

export const DEFAULT_CAP_HOURS = 8;

export const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Tính số giờ thực tế của phiên làm việc.
 * Công thức: (now - startedAt) - pausedSeconds - thời gian chờ tài liệu mở - thời gian tạm dừng mở.
 */
export function sessionHours(o: {
  startedAt: Date | string | null;
  now?: Date;
  pausedSeconds?: number;
  waitStartedAt?: Date | string | null;
  pausedAt?: Date | string | null;
}): number {
  if (!o.startedAt) return 0;

  const started = typeof o.startedAt === "string" ? new Date(o.startedAt) : o.startedAt;
  const now = o.now ?? new Date();
  const pausedSec = o.pausedSeconds ?? 0;

  const openWait = o.waitStartedAt
    ? Math.floor((now.getTime() - new Date(o.waitStartedAt).getTime()) / 1000)
    : 0;
  const openPause = o.pausedAt
    ? Math.floor((now.getTime() - new Date(o.pausedAt).getTime()) / 1000)
    : 0;

  const totalElapsed = (now.getTime() - started.getTime()) / 1000;
  const netSeconds = Math.max(0, totalElapsed - pausedSec - Math.max(0, openWait) - Math.max(0, openPause));

  return Math.max(0, round2(netSeconds / 3600));
}

/**
 * Áp trần giờ làm việc (hoursCapped):
 * - Nếu chuyên viên quên tắt timer qua đêm hoặc thời gian chạy vượt quá trần:
 *   Trần = max(8h, round2(2 * benchmarkHours)).
 * - Nếu số giờ > trần: cắt bằng trần và gán cờ capped = true.
 * - Nếu số giờ <= trần: giữ nguyên và capped = false.
 */
export function applyCap(
  hours: number,
  benchmarkHours?: number | null,
  fallbackCap = DEFAULT_CAP_HOURS
): { hours: number; capped: boolean } {
  const cap =
    benchmarkHours && benchmarkHours > 0
      ? Math.max(fallbackCap, round2(benchmarkHours * 2))
      : fallbackCap;

  if (hours > cap) {
    return { hours: cap, capped: true };
  }
  return { hours: round2(hours), capped: false };
}
