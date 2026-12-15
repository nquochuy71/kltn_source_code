import { describe, it, expect } from "vitest";
import { sessionHours, applyCap, DEFAULT_CAP_HOURS } from "../work-time";

const H = 3_600_000;
const at = (ms: number) => new Date(ms);

describe("sessionHours - Tính giờ làm việc thực tế", () => {
  it("chưa bắt đầu → 0 giờ", () => {
    expect(sessionHours({ startedAt: null, now: at(H), pausedSeconds: 0, waitStartedAt: null, pausedAt: null })).toBe(0);
  });

  it("3h trôi qua không tạm dừng → 3h", () => {
    expect(sessionHours({ startedAt: at(0), now: at(3 * H), pausedSeconds: 0, waitStartedAt: null, pausedAt: null })).toBe(3);
  });

  it("trừ pausedSeconds tích lũy (3h trôi qua − 1h tạm dừng = 2h)", () => {
    expect(sessionHours({ startedAt: at(0), now: at(3 * H), pausedSeconds: 3600, waitStartedAt: null, pausedAt: null })).toBe(2);
  });

  it("đang Tạm dừng (pausedAt mở) → trừ luôn quãng thời gian đang dừng", () => {
    expect(sessionHours({ startedAt: at(0), now: at(3 * H), pausedSeconds: 0, waitStartedAt: null, pausedAt: at(2 * H) })).toBe(2);
  });

  it("đang Chờ tài liệu (waitStartedAt mở) → trừ thời gian chờ tài liệu", () => {
    expect(sessionHours({ startedAt: at(0), now: at(4 * H), pausedSeconds: 3600, waitStartedAt: at(3 * H), pausedAt: null })).toBe(2);
  });

  it("không bao giờ ra số âm", () => {
    expect(sessionHours({ startedAt: at(0), now: at(H), pausedSeconds: 99999, waitStartedAt: null, pausedAt: null })).toBe(0);
  });

  it("đóng băng khi tạm dừng: dừng ở giờ thứ 8, hoàn thành sau nhiều ngày → chỉ tính 8h", () => {
    expect(sessionHours({ startedAt: at(0), now: at(14 * 24 * H), pausedSeconds: 0, waitStartedAt: null, pausedAt: at(8 * H) })).toBe(8);
  });
});

describe("applyCap - Áp trần giờ công việc (hoursCapped)", () => {
  it("nhỏ hơn hoặc bằng trần mặc định (8h) → giữ nguyên, capped = false", () => {
    expect(applyCap(7.5)).toEqual({ hours: 7.5, capped: false });
    expect(applyCap(8)).toEqual({ hours: 8, capped: false });
  });

  it("vượt quá trần mặc định → cắt còn trần và capped = true", () => {
    expect(applyCap(31.5)).toEqual({ hours: DEFAULT_CAP_HOURS, capped: true });
    expect(applyCap(9.2)).toEqual({ hours: DEFAULT_CAP_HOURS, capped: true });
  });

  it("áp dụng trần động dựa trên benchmarkHours: max(8, 2 * benchmarkHours)", () => {
    // benchmark 5h -> trần = 10h
    expect(applyCap(9.5, 5)).toEqual({ hours: 9.5, capped: false });
    expect(applyCap(12, 5)).toEqual({ hours: 10, capped: true });

    // benchmark 2h -> trần = max(8, 4) = 8h
    expect(applyCap(7, 2)).toEqual({ hours: 7, capped: false });
    expect(applyCap(9, 2)).toEqual({ hours: 8, capped: true });
  });
});
