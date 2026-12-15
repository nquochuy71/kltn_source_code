import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";

describe("generated Prisma Client", () => {
  it("includes the prepaid ledger allocation required by finance reporting", () => {
    const ledger = Prisma.dmmf.datamodel.models.find((model) => model.name === "PaymentLedger");
    expect(ledger?.fields.find((field) => field.name === "prepaidDelta")).toMatchObject({
      type: "BigInt",
      isRequired: false,
    });
  });
});
