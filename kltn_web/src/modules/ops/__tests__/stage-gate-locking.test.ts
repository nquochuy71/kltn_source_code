import { describe, it, expect } from "vitest";
import { computeGateDone, phaseGateLocked } from "../parent-status";

describe("Stage Gate Locking Logic (phaseGateLocked & computeGateDone)", () => {
  it("locks ALL subsequent phases (transitive lock) when Stage 1 gate is incomplete", () => {
    const gateIds = new Set(["gate-1"]);
    const steps = [
      { phase: 1, templateId: "gate-1", isGate: true, status: "IN_PROGRESS" },
    ];
    const gateDone = computeGateDone(steps, gateIds);
    expect(gateDone[1]).toBe(false);

    // Giai đoạn 1 luôn mở để thực hiện
    expect(phaseGateLocked(1, gateDone)).toBe(false);

    // Giai đoạn 2 bị khóa vì Gate 1 chưa xong
    expect(phaseGateLocked(2, gateDone)).toBe(true);

    // Giai đoạn 3 và 4 CŨNG PHẢI BỊ KHÓA dù GĐ2 không có bước Gate (chống nhảy cóc)
    expect(phaseGateLocked(3, gateDone)).toBe(true);
    expect(phaseGateLocked(4, gateDone)).toBe(true);
  });

  it("unlocks Stage 2 when Stage 1 gate is DONE, but keeps Stage 3 locked if Stage 2 gate is incomplete", () => {
    const gateIds = new Set(["gate-1", "gate-2"]);
    const steps = [
      { phase: 1, templateId: "gate-1", isGate: true, status: "DONE" },
      { phase: 2, templateId: "gate-2", isGate: true, status: "TODO" },
    ];
    const gateDone = computeGateDone(steps, gateIds);
    expect(gateDone[1]).toBe(true);
    expect(gateDone[2]).toBe(false);

    // Giai đoạn 1: mở
    expect(phaseGateLocked(1, gateDone)).toBe(false);
    // Giai đoạn 2: mở vì Gate 1 đã xong
    expect(phaseGateLocked(2, gateDone)).toBe(false);
    // Giai đoạn 3: bị khóa vì Gate 2 chưa xong
    expect(phaseGateLocked(3, gateDone)).toBe(true);
  });

  it("unlocks Stage 3 when Stage 1 gate is DONE and Stage 2 has no gate", () => {
    const gateIds = new Set(["gate-1"]);
    const steps = [
      { phase: 1, templateId: "gate-1", isGate: true, status: "SUBMITTED" },
      { phase: 2, templateId: "normal-2", isGate: false, status: "TODO" },
    ];
    const gateDone = computeGateDone(steps, gateIds);
    expect(gateDone[1]).toBe(true);
    expect(gateDone[2]).toBeUndefined();

    expect(phaseGateLocked(1, gateDone)).toBe(false);
    expect(phaseGateLocked(2, gateDone)).toBe(false);
    expect(phaseGateLocked(3, gateDone)).toBe(false);
  });

  it("respects enforcePrevGate = false to open stage freely even if earlier gate is incomplete", () => {
    const gateDone: Record<number, boolean> = { 1: false };
    const stageEnforceGate: Record<number, boolean> = {
      2: true,
      3: false, // GĐ 3 mở tự do không phụ thuộc GĐ trước
    };

    // GĐ 2 tuân thủ Gate 1 -> bị khóa
    expect(phaseGateLocked(2, gateDone, stageEnforceGate)).toBe(true);
    // GĐ 3 cấu hình enforcePrevGate = false -> mở tự do
    expect(phaseGateLocked(3, gateDone, stageEnforceGate)).toBe(false);
  });

  it("requires ALL gates in a phase to be DONE when a phase has multiple gates", () => {
    const gateIds = new Set(["gate-1a", "gate-1b"]);
    const steps = [
      { phase: 1, templateId: "gate-1a", isGate: true, status: "DONE" },
      { phase: 1, templateId: "gate-1b", isGate: true, status: "TODO" }, // Chưa xong
    ];
    const gateDone = computeGateDone(steps, gateIds);
    // Cả 2 gate đều ở phase 1 -> out[1] phải là false vì gate-1b chưa xong
    expect(gateDone[1]).toBe(false);
    expect(phaseGateLocked(2, gateDone)).toBe(true);
  });
});
