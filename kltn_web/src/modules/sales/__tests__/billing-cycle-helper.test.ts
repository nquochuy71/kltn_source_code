import { describe, it, expect } from "vitest";
import {
  inferBillingCycle,
  determineWorkFrequency,
  formatBillingCycleOption,
} from "../lib/billing-cycle-helper";

describe("billing-cycle-helper", () => {
  it("suy luận đúng 'QUY' khi chọn gói Kế toán thuế trọn gói theo quý từ Catalog", () => {
    const cycle = inferBillingCycle({
      serviceName: "Kế toán thuế trọn gói theo quý",
      catalogItem: {
        code: "KT-DINH-KY-QUY",
        name: "Kế toán thuế trọn gói theo quý",
        billingCycles: ["QUY"],
        unit: "Quý",
        taxPeriodType: "QUARTERLY",
      },
      leadTaxPeriod: "QUY",
      existingBillingType: "ONEOFF", // do bug cũ lưu nhầm ONEOFF
    });
    expect(cycle).toBe("QUY");
  });

  it("suy luận đúng 'QUY' từ tên dịch vụ kể cả khi không có catalogItem", () => {
    const cycle = inferBillingCycle({
      serviceName: "Kế toán thuế trọn gói theo quý",
      leadTaxPeriod: "QUY",
      existingBillingType: "ONEOFF",
    });
    expect(cycle).toBe("QUY");
  });

  it("suy luận đúng 'QUY' khi tên là Kế toán trọn gói và leadTaxPeriod = 'QUY'", () => {
    const cycle = inferBillingCycle({
      serviceName: "Kế toán trọn gói",
      leadTaxPeriod: "QUY",
    });
    expect(cycle).toBe("QUY");
  });

  it("suy luận đúng 'THANG' khi chọn gói Kế toán theo tháng", () => {
    const cycle = inferBillingCycle({
      serviceName: "Kế toán thuế trọn gói theo tháng",
      catalogItem: {
        code: "KT-DINH-KY-THANG",
        name: "Kế toán thuế trọn gói theo tháng",
        billingCycles: ["THANG"],
        unit: "Tháng",
      },
      leadTaxPeriod: "THANG",
    });
    expect(cycle).toBe("THANG");
  });

  it("suy luận đúng 'VU_VIEC' cho dịch vụ thành lập công ty hay pháp lý", () => {
    const cycle = inferBillingCycle({
      serviceName: "Thành lập doanh nghiệp trọn gói",
      catalogItem: {
        code: "PL-THANH-LAP",
        name: "Thành lập doanh nghiệp trọn gói",
        serviceType: "ONEOFF",
      },
    });
    expect(cycle).toBe("VU_VIEC");
  });

  describe("determineWorkFrequency", () => {
    it("đối với gói Quý, tần suất công việc thực tế phải là 'THANG' để làm chứng từ 2 tháng đầu", () => {
      const freq = determineWorkFrequency("QUY", "Kế toán thuế trọn gói theo quý");
      expect(freq).toBe("THANG");
    });

    it("đối với gói Tháng, tần suất công việc là 'THANG'", () => {
      const freq = determineWorkFrequency("THANG", "Kế toán thuế trọn gói theo tháng");
      expect(freq).toBe("THANG");
    });

    it("đối với gói Vụ việc, tần suất là 'VU_VIEC'", () => {
      const freq = determineWorkFrequency("VU_VIEC", "Thành lập công ty");
      expect(freq).toBe("VU_VIEC");
    });
  });

  describe("formatBillingCycleOption", () => {
    it("định dạng đúng nhãn tiếng Việt", () => {
      expect(formatBillingCycleOption("QUY")).toContain("Hàng quý");
      expect(formatBillingCycleOption("THANG")).toContain("Hàng tháng");
      expect(formatBillingCycleOption("VU_VIEC")).toContain("Vụ việc");
    });
  });
});
