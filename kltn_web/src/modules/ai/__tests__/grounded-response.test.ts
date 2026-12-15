import { describe, expect, it } from "vitest";
import {
  extractGroundedAggregate,
  extractGroundedBreakdown,
  extractGroundedRecords,
  buildGroundedExportTable,
  formatGroundedAggregateAnswer,
  formatGroundedBreakdownAnswer,
  formatGroundedRecordAnswer,
} from "../grounded-response";

describe("grounded aggregate responses", () => {
  it("tạo câu trả lời đếm xác định từ tool result", () => {
    const result = extractGroundedAggregate({
      resource: "employee",
      action: "read",
      scopeApplied: true,
      total: 22,
      rowCount: 0,
      results: [],
      aggregate: { operation: "count", value: 22 },
    });

    expect(formatGroundedAggregateAnswer(result ? [result] : [])).toContain("22 nhân viên");
  });

  it("đọc aggregate nằm trong lớp executionResult của dữ liệu lịch sử", () => {
    const result = extractGroundedAggregate({
      executionResult: {
        resource: "invoice",
        aggregate: { operation: "sum", field: "amount", value: 3_000_000 },
      },
    });

    expect(formatGroundedAggregateAnswer(result ? [result] : [])).toContain("3.000.000 ₫");
  });

  it("không ghi đè câu trả lời khi có nhiều aggregate cần AI tổng hợp", () => {
    const aggregate = {
      resource: "employee",
      aggregate: { operation: "count" as const, value: 22 },
    };
    expect(formatGroundedAggregateAnswer([aggregate, aggregate])).toBeNull();
  });

  it("hiển thị và xuất tên nhân viên từ nhãn của backend, giữ nguyên số việc", () => {
    const data = { resource: "task", aggregate: {
      operation: "groupBy" as const, field: "workerId", groups: [
        { key: "staff-1", label: "Nguyễn Minh Châu", value: 7 },
        { key: "staff-2", label: "Lê Hoàng Cường", value: 4 },
      ],
    } };
    const answer = formatGroundedAggregateAnswer([data]);
    expect(answer).toContain("| Nguyễn Minh Châu | 7 |");
    expect(answer).not.toContain("staff-1");
    expect(buildGroundedExportTable(data)).toMatchObject({
      headers: ["Người thực hiện", "Số lượng"], rows: [["Nguyễn Minh Châu", 7], ["Lê Hoàng Cường", 4]],
    });
  });

  it("tạo bảng trạng thái kèm tên trực tiếp từ breakdown của backend", () => {
    const result = extractGroundedBreakdown({
      resource: "customer_onboarding",
      total: 2,
      rowCount: 2,
      results: [
        { name: "Công ty Một", onboardingStatus: "PENDING" },
        { name: "Công ty Hai", onboardingStatus: "ACTIVE" },
      ],
      breakdown: {
        field: "onboardingStatus",
        groups: [
          { key: "PENDING", value: 1 },
          { key: "ACTIVE", value: 1 },
        ],
      },
    });

    const answer = formatGroundedBreakdownAnswer(result ? [result] : []);
    expect(answer).toContain("Công ty Một");
    expect(answer).toContain("Công ty Hai");
    expect(answer).toContain("| PENDING | 1 |");
  });

  it("renders attendance facts from backend rows without model rewriting", () => {
    const result = extractGroundedRecords({
      resource: "attendance",
      action: "read",
      scopeApplied: true,
      total: 2,
      rowCount: 2,
      results: [{
        employeeName: "Nguyễn Văn An",
        employeeCode: "NV26001",
        date: "2026-09-29",
        status: "NEEDS_REVIEW",
        checkInTime: "2026-09-28T19:53:11.895Z",
        checkOutTime: "2026-09-28T19:53:36.086Z",
        isLate: false,
        isEarlyLeave: true,
        workHours: 0,
        workMode: "OFFICE",
        source: "WEB",
      }],
    });

    const answer = formatGroundedRecordAnswer(result ? [result] : []);
    expect(answer).toContain("Nguyễn Văn An");
    expect(answer).toContain("29/09/2026 02:53:11");
    expect(answer).toContain("Cần xem xét");
    expect(answer).toContain("| Không | Có | Tại văn phòng |");
    expect(answer).not.toContain("08:00");
    expect(answer).not.toContain("WEB");
  });

  it("builds Excel rows from grounded attendance data without model-authored values", () => {
    const table = buildGroundedExportTable({
      resource: "attendance",
      total: 1,
      rowCount: 1,
      results: [{
        employeeName: "Nguyễn Văn An",
        date: "2026-09-29",
        status: "NEEDS_REVIEW",
        checkInTime: "2026-09-29T01:05:00.000Z",
        checkOutTime: "2026-09-29T08:00:00.000Z",
        workHours: 6.9,
      }],
    });

    expect(table?.headers).toEqual([
      "Nhân viên",
      "Ngày",
      "Trạng thái",
      "Check-in",
      "Check-out",
      "Số giờ",
    ]);
    expect(table?.rows[0]).toEqual([
      "Nguyễn Văn An",
      "29/09/2026",
      "Cần xem xét",
      "29/09/2026 08:05:00",
      "29/09/2026 15:00:00",
      6.9,
    ]);
  });
});
