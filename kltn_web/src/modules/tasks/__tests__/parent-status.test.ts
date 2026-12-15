import { describe, it, expect } from "vitest";
import { deriveParentStatus, computeGateDone, phaseGateLocked } from "@/modules/ops/parent-status";
import { isParentJob, MONTHLY_JOB, ADHOC_JOB, CATEGORY_JOB } from "../kind";

describe("Parent Task Rollup Engine & Gate Lock Tests (Task 1.3 & Task 2.2)", () => {
  describe("isParentJob classification", () => {
    it("nhận diện đúng MONTHLY_JOB, ADHOC_JOB, CATEGORY_JOB là công việc chính", () => {
      expect(isParentJob(MONTHLY_JOB)).toBe(true);
      expect(isParentJob(ADHOC_JOB)).toBe(true);
      expect(isParentJob(CATEGORY_JOB)).toBe(true);
      expect(isParentJob("ADHOC_GROUP")).toBe(false);
      expect(isParentJob("STANDALONE")).toBe(false);
      expect(isParentJob(null)).toBe(false);
      expect(isParentJob(undefined)).toBe(false);
    });

    it("nhận diện đúng task gốc (parentTaskId === null) hoặc task có bước con (hasChildren = true)", () => {
      expect(isParentJob("CUSTOM_PERIOD", null)).toBe(true);
      expect(isParentJob(null, null)).toBe(false); // type là null
      expect(isParentJob("STEP", "parent-uuid-1", true)).toBe(true); // có bước con
      expect(isParentJob("STEP", "parent-uuid-1", false)).toBe(false); // bước con bình thường
    });
  });

  describe("deriveParentStatus pure calculation", () => {
    it("trả về null nếu danh sách con rỗng", () => {
      expect(deriveParentStatus([])).toBeNull();
    });

    it("chỉ STUCK tạo vướng mắc, hoàn tác không tự tạo vướng mắc", () => {
      expect(
        deriveParentStatus([
          { phase: 1, status: "IN_PROGRESS" },
          { phase: 1, status: "STUCK" },
          { phase: 2, status: "TODO" },
        ])
      ).toBe("STUCK");

      expect(
        deriveParentStatus([
          { phase: 1, status: "DONE", revertPending: true },
          { phase: 2, status: "WAITING_DOCS" },
        ])
      ).toBe("WAITING_DOCS");
    });

    it("ưu tiên số 2: nếu có con WAITING_DOCS (và không có STUCK) -> cha thành WAITING_DOCS", () => {
      expect(
        deriveParentStatus([
          { phase: 1, status: "IN_PROGRESS" },
          { phase: 1, status: "WAITING_DOCS" },
          { phase: 2, status: "TODO" },
        ])
      ).toBe("WAITING_DOCS");
    });

    it("ưu tiên số 3: tất cả con đã hoàn thành", () => {
      // Giai đoạn cuối (phase >= 2) -> SUBMITTED
      expect(
        deriveParentStatus([
          { phase: 1, status: "DONE" },
          { phase: 2, status: "DONE" },
          { phase: 3, status: "SUBMITTED" },
        ])
      ).toBe("DONE");

      // Giai đoạn đơn giản (maxPhase < 2) -> DONE
      expect(
        deriveParentStatus([
          { phase: 1, status: "DONE" },
          { phase: 1, status: "DONE" },
        ])
      ).toBe("DONE");
    });

    it("ưu tiên số 4: tất cả các bước chưa xong đều đang REVIEW (người thực hiện đã làm hết) -> cha là REVIEW", () => {
      expect(
        deriveParentStatus([
          { phase: 1, status: "DONE" },
          { phase: 2, status: "DONE" },
          { phase: 3, status: "DONE" },
          { phase: 3, status: "REVIEW" },
        ])
      ).toBe("REVIEW");
    });

    it("ưu tiên số 5: đang xử lý dở dang -> cha là IN_PROGRESS", () => {
      expect(
        deriveParentStatus([
          { phase: 1, status: "DONE" },
          { phase: 2, status: "TODO" },
        ])
      ).toBe("TODO");

      expect(
        deriveParentStatus([
          { phase: 1, status: "IN_PROGRESS" },
          { phase: 2, status: "TODO" },
        ])
      ).toBe("IN_PROGRESS");
    });

    it("ưu tiên số 6: chưa có con nào bắt đầu -> cha là TODO", () => {
      expect(
        deriveParentStatus([
          { phase: 1, status: "TODO" },
          { phase: 2, status: "TODO" },
        ])
      ).toBe("TODO");
    });
  });

  it("một REVIEW ưu tiên hơn mọi IN_PROGRESS/TODO", () => {
    expect(deriveParentStatus([{ phase: 1, status: "REVIEW" }, ...Array.from({ length: 20 }, () => ({ phase: 2, status: "TODO" }))])).toBe("REVIEW");
  });
  it("DONE cần QC vẫn đang làm, SUBMITTED mới hoàn tất", () => {
    expect(deriveParentStatus([{ phase: 3, status: "DONE", requiresReview: true }])).toBe("IN_PROGRESS");
    expect(deriveParentStatus([{ phase: 3, status: "SUBMITTED", requiresReview: true }])).toBe("DONE");
  });

  describe("computeGateDone & phaseGateLocked", () => {
    it("tính đúng gateDone khi bước chốt chặn hoàn tất", () => {
      const gateIds = new Set(["tpl-gate-1", "tpl-gate-2"]);
      const steps = [
        { phase: 1, templateId: "tpl-gate-1", isGate: true, status: "DONE" },
        { phase: 2, templateId: "tpl-gate-2", isGate: true, status: "IN_PROGRESS" },
      ];
      const gateDone = computeGateDone(steps, gateIds);
      expect(gateDone[1]).toBe(true);
      expect(gateDone[2]).toBe(false);

      // Phase 2 không bị chặn vì Gate 1 đã DONE
      expect(phaseGateLocked(2, gateDone)).toBe(false);
      // Phase 3 bị chặn vì Gate 2 chưa DONE
      expect(phaseGateLocked(3, gateDone)).toBe(true);
    });
  });
});
