import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyCronSecret: vi.fn(),
  runMonthlyInvoicesCronJob: vi.fn(),
}));

vi.mock("@/lib/cron/cron-auth", () => ({ verifyCronSecret: mocks.verifyCronSecret }));
vi.mock("@/modules/cron/cron-service", () => ({
  runMonthlyInvoicesCronJob: mocks.runMonthlyInvoicesCronJob,
}));

import { POST } from "./route";

function post(body: unknown, secret = "test-secret") {
  return new Request("http://localhost/api/internal/cron/monthly-invoices", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-cron-secret": secret,
    },
    body: JSON.stringify(body),
  });
}

describe("monthly invoice cron route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyCronSecret.mockReturnValue(true);
    mocks.runMonthlyInvoicesCronJob.mockResolvedValue({
      jobName: "monthly-invoices",
      scheduleKey: "2026-09",
      status: "SUCCESS",
      dryRun: false,
      scannedCount: 1,
      createdCount: 1,
      updatedCount: 0,
      skippedCount: 0,
      failedCount: 0,
    });
  });

  it("rejects a request without a valid cron secret", async () => {
    mocks.verifyCronSecret.mockReturnValue(false);

    const response = await POST(post({ period: "2026-09" }, "wrong-secret"));

    expect(response.status).toBe(401);
    expect(mocks.runMonthlyInvoicesCronJob).not.toHaveBeenCalled();
  });

  it("rejects an invalid business period before invoking the cron service", async () => {
    const response = await POST(post({ period: "2026-13" }));

    expect(response.status).toBe(422);
    expect(mocks.runMonthlyInvoicesCronJob).not.toHaveBeenCalled();
  });

  it("passes validated options to the cron service", async () => {
    const response = await POST(post({
      period: "2026-09",
      dryRun: true,
      triggeredBy: "tester",
      schedulerName: "vitest",
    }));

    expect(response.status).toBe(200);
    expect(mocks.runMonthlyInvoicesCronJob).toHaveBeenCalledWith({
      period: "2026-09",
      dryRun: true,
      triggeredBy: "tester",
      schedulerName: "vitest",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it.each([
    ["SKIPPED", 409],
    ["FAILED", 500],
  ])("maps %s cron results to HTTP %i", async (status, expectedHttpStatus) => {
    mocks.runMonthlyInvoicesCronJob.mockResolvedValue({
      jobName: "monthly-invoices",
      scheduleKey: "2026-09",
      status,
      dryRun: false,
      scannedCount: 0,
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      failedCount: status === "FAILED" ? 1 : 0,
    });

    const response = await POST(post({ period: "2026-09" }));

    expect(response.status).toBe(expectedHttpStatus);
  });
});
