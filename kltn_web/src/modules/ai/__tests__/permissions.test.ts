import { Role } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { deriveAllowedAiDomains } from "../permissions";

describe("AI domain permissions", () => {
  it("CEO được truy cập toàn bộ miền AI", () => {
    const domains = deriveAllowedAiDomains(Role.CEO, []);
    expect(domains).toEqual(expect.objectContaining(new Set(["sales", "crm", "contracts", "tasks", "finance", "hr"])));
  });

  it("chỉ mở CRM khi có cả quyền AI và quyền dữ liệu gốc", () => {
    const domains = deriveAllowedAiDomains(Role.SALES, ["ai.chat", "ai.crm", "crm.view"]);
    expect(domains.has("crm")).toBe(true);
  });

  it("không mở CRM nếu thiếu quyền dữ liệu gốc", () => {
    const domains = deriveAllowedAiDomains(Role.SALES, ["ai.chat", "ai.crm"]);
    expect(domains.has("crm")).toBe(false);
  });
});
