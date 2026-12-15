import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AiMutationConfirmationCard } from "../components/AiMutationConfirmationCard";
import type { AiMutationConfirmation } from "../schema";

describe("historical tool confirmations", () => {
  const confirmation: AiMutationConfirmation = { id: "historical", resource: "dynamic_tool", action: "create", status: "pending",
    summary: "Synthetic historical confirmation", expiresAt: new Date(Date.now() + 60_000).toISOString() };
  it.each(["customer", "task", "dynamic_tool"] as const)("keeps %s history readable while removing its execution controls", resource => {
    const html = renderToStaticMarkup(<AiMutationConfirmationCard confirmation={{ ...confirmation, resource }} onResolved={vi.fn()} />);
    expect(html).toContain(confirmation.summary);
    expect(html).toContain("Chức năng đã ngừng");
    expect(html).not.toContain("<button");
  });
  it("keeps approval controls for supported dashboard mutations", () => {
    const html = renderToStaticMarkup(<AiMutationConfirmationCard confirmation={{ ...confirmation, resource: "dashboard" }} onResolved={vi.fn()} />);
    expect(html).toContain("Xác nhận");
    expect(html).toContain("Chờ xác nhận");
  });
});
