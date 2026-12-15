import { describe, expect, it } from "vitest";
import { customerSchema } from "../schema";
import { taxCodeVariants } from "@/lib/tax-validator";

const customer = {
  name: "Khách thử nghiệm", address: "Địa chỉ thử nghiệm", businessField: "Dịch vụ",
  legalRepName: "Người đại diện", legalRepTitle: "Giám đốc", managerId: "manager", assigneeId: "assignee",
};

describe("CRM tax identifiers", () => {
  it("normalizes branch identifiers and finds both historical formats", () => {
    expect(customerSchema.parse({ ...customer, taxCode: "0318999111001" }).taxCode).toBe("0318999111-001");
    expect(taxCodeVariants("0318999111-001")).toEqual(["0318999111-001", "0318999111001"]);
  });

  it("stores the household identifier separately from a company tax code", () => {
    const taxCode = "079099001234";
    expect(customerSchema.parse({ ...customer, customerType: "HO_KINH_DOANH", taxCode }))
      .toMatchObject({ identityCard: taxCode, taxCode: "" });
    expect(customerSchema.safeParse({ ...customer, taxCode }).success).toBe(false);
  });

  it("rejects invalid tax input and requires workers for payroll", () => {
    const parsed = customerSchema.safeParse({ ...customer, taxCode: "AB0318999111", hasPayrollBhxh: true });
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(parsed.error.issues.map((issue) => issue.path[0])).toEqual(["taxCode", "employeeCount"]);
  });
});
