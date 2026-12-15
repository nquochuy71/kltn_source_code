import { describe, expect, it } from "vitest";
import { buildAiTemporalInstruction, resolveAiBusinessDate } from "../temporal-context";

const referenceDate = "2026-09-29";

describe("AI temporal context", () => {
  it.each([
    ["Chấm công hôm nay", "2026-09-29"],
    ["Tình hình chấm công hiện tại", "2026-09-29"],
    ["Bây giờ có ai chưa check-in?", "2026-09-29"],
    ["Chấm công hôm qua", "2026-09-28"],
    ["Chấm công hôm kia", "2026-09-27"],
    ["Đơn làm việc từ xa ngày mai", "2026-09-30"],
    ["Đơn nghỉ phép ngày kia", "2026-10-01"],
  ])("chuẩn hóa %s", (message, expected) => {
    expect(resolveAiBusinessDate(message, referenceDate)).toBe(expected);
  });

  it("ưu tiên ngày cụ thể hơn biểu thức tương đối", () => {
    expect(resolveAiBusinessDate("Chấm công hôm nay 15/10/2023", referenceDate)).toBe("2023-10-15");
    expect(resolveAiBusinessDate("Chấm công ngày 2026-10-02", referenceDate)).toBe("2026-10-02");
  });

  it("không tự đoán cụm ngày mơ hồ", () => {
    expect(resolveAiBusinessDate("Xem chấm công hôm trước", referenceDate)).toBeNull();
  });

  it("đưa ngày Việt Nam hiện tại vào chỉ dẫn cho model", () => {
    const instruction = buildAiTemporalInstruction(referenceDate);
    expect(instruction).toContain("2026-09-29");
    expect(instruction).toContain("29/09/2026");
    expect(instruction).toContain("giữ nguyên giá trị từ tool");
  });
});
