import type { Customer } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { toCustomerFormData } from "../customer-profile-data";

describe("customer profile editor payload", () => {
  it("does not forward financial balances or included relations to the client editor", () => {
    const customer = {
      id: "customer-1", name: "Khách kiểm thử", charterCapital: 12_000_000n,
      prepaidBalance: 8_000_000n, importRowId: "import-private", deletedAt: null,
      contracts: [{ id: "contract-1", grossFee: 100_000_000n }],
      manager: { id: "manager-1", password: "private-value" },
    } as unknown as Customer;

    const result = toCustomerFormData(customer);
    expect(result).toMatchObject({ id: "customer-1", name: "Khách kiểm thử", charterCapital: 12_000_000 });
    for (const key of ["prepaidBalance", "importRowId", "deletedAt", "contracts", "manager"]) {
      expect(result).not.toHaveProperty(key);
    }
    expect(() => JSON.stringify(result)).not.toThrow();
  });

  it("keeps assignment, review notes and custom fields available for editing", () => {
    const editable = {
      id: "customer-1", managerId: "manager-1", assigneeId: "assignee-1", executorId: "executor-1",
      needsReview: true, reviewNote: "Kiểm tra hồ sơ", scaleNote: "Ghi chú bàn giao",
      identityCard: "079099001234", customFields: { hasImportExport: false },
    };
    expect(toCustomerFormData({ ...editable, charterCapital: null } as unknown as Customer))
      .toMatchObject({ ...editable, charterCapital: null });
  });

  it("preserves a zero amount rather than treating it as missing", () => {
    expect(toCustomerFormData({ charterCapital: 0n } as Customer).charterCapital).toBe(0);
  });
});
