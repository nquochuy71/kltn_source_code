import { describe, it, expect } from "vitest";
import { getStandardPeriods, STANDARD_SERVICE_CATEGORIES, DUE_LABEL } from "../filters-util";

describe("TaskFilters Utilities (Task 2.1)", () => {
  it("sinh đúng danh sách kỳ kế toán từ mốc thời gian giữa năm (T6/2026)", () => {
    const testDate = new Date(2026, 5, 15); // Tháng 6/2026 (Q2)
    const periods = getStandardPeriods(testDate);

    expect(periods).toHaveLength(4);
    expect(periods[0]).toEqual({ value: "2026-06", label: "Tháng này (2026-06)" });
    expect(periods[1]).toEqual({ value: "2026-05", label: "Tháng trước (2026-05)" });
    expect(periods[2]).toEqual({ value: "2026-Q2", label: "Quý này (2026-Q2)" });
    expect(periods[3]).toEqual({ value: "2026-Q1", label: "Quý trước (2026-Q1)" });
  });

  it("xử lý chính xác chuyển giao năm tài chính (T1/2026 lùi về T12/2025 và Q4/2025)", () => {
    const testDate = new Date(2026, 0, 10); // Tháng 1/2026 (Q1)
    const periods = getStandardPeriods(testDate);

    expect(periods).toHaveLength(4);
    expect(periods[0]).toEqual({ value: "2026-01", label: "Tháng này (2026-01)" });
    expect(periods[1]).toEqual({ value: "2025-12", label: "Tháng trước (2025-12)" });
    expect(periods[2]).toEqual({ value: "2026-Q1", label: "Quý này (2026-Q1)" });
    expect(periods[3]).toEqual({ value: "2025-Q4", label: "Quý trước (2025-Q4)" });
  });

  it("chứa đầy đủ các nhóm dịch vụ kế toán/pháp lý chuẩn", () => {
    const codes = STANDARD_SERVICE_CATEGORIES.map((c) => c.code);
    expect(codes).toContain("ACC");
    expect(codes).toContain("LEG");
    expect(codes).toContain("HR");
  });

  it("định dạng đúng các nhãn hạn chót thông dụng", () => {
    expect(DUE_LABEL.today).toBe("Hôm nay");
    expect(DUE_LABEL.next7).toBe("7 ngày tới");
    expect(DUE_LABEL.overdue).toBe("Quá hạn");
  });
});
