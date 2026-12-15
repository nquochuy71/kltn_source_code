import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { isSkippedCronResponse, waitForBackend } from "../cron-http.mjs";
import { GET } from "../../src/app/api/health/route";

async function fixture(handler) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { url: `http://127.0.0.1:${server.address().port}`, close: async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  } };
}

describe("cron backend readiness", () => {
  it("waits through startup responses without sending any job requests", async () => {
    const requests = [];
    const app = await fixture(async (request, response) => {
      requests.push(`${request.method} ${request.url}`);
      if (requests.length < 3) { response.writeHead(503); response.end("starting"); return; }
      response.setHeader("Content-Type", "application/json");
      response.end(await GET().text());
    });
    try {
      await waitForBackend(app.url, { intervalMs: 5, timeoutMs: 1_000 });
      expect(requests).toEqual(Array(3).fill("GET /api/health"));
    } finally { await app.close(); }
  });

  it("does not accept an unrelated server or a redirect as ready", async () => {
    for (const mode of ["unrelated", "redirect"]) {
      const app = await fixture((_request, response) => {
        if (mode === "redirect") response.writeHead(302, { Location: "/login" });
        response.end(JSON.stringify({ status: "ok", service: "other-app" }));
      });
      try { await expect(waitForBackend(app.url, { intervalMs: 5, timeoutMs: 80 })).rejects.toThrow(/chưa sẵn sàng/); }
      finally { await app.close(); }
    }
  });

  it("bounds a health request whose response never arrives", async () => {
    const app = await fixture(() => {});
    try { await expect(waitForBackend(app.url, { intervalMs: 5, timeoutMs: 80, requestTimeoutMs: 15 })).rejects.toThrow(/chưa sẵn sàng/); }
    finally { await app.close(); }
  });

  it("exposes no environment or database information in the readiness response", async () => {
    const response = GET();
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "ok", service: "kltn-web" });
  });

  it("starts the actual worker schedules only after the backend is ready", async () => {
    let ready = false, jobRequests = 0;
    const app = await fixture(async (request, response) => {
      response.setHeader("Content-Type", "application/json");
      if (request.url === "/api/health") {
        response.writeHead(ready ? 200 : 503);
        response.end(ready ? await GET().text() : JSON.stringify({ status: "starting" }));
      } else {
        jobRequests++;
        response.end(JSON.stringify({ success: true, data: { processed: 0, failed: 0 } }));
      }
    });
    let output = "";
    const child = spawn(process.execPath, ["scripts/cron-worker.mjs"], { cwd: process.cwd(), windowsHide: true,
      env: { ...process.env, INTERNAL_APP_URL: app.url, CRON_SECRET: "synthetic-worker-test-only", MOBILE_PUSH_ENABLED: "true", MISA_TEST_ENABLED: "false" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.setEncoding("utf8").on("data", data => { output += data; });
    child.stderr.setEncoding("utf8").on("data", data => { output += data; });
    try {
      await delay(600);
      expect(jobRequests).toBe(0);
      expect(output).not.toContain("Scheduler Engine Started");
      ready = true;
      const limit = Date.now() + 7_000;
      while (!jobRequests && Date.now() < limit) await delay(50);
      expect(jobRequests).toBeGreaterThan(0);
      expect(output).toContain("Scheduler Engine Started");
      expect(output).not.toContain("fetch failed");
    } finally {
      if (child.exitCode === null) { const exited = once(child, "exit"); child.kill("SIGTERM"); await exited; }
      await app.close();
    }
  }, 10_000);
});

describe("cron duplicate-run responses", () => {
  it("recognizes both API envelopes used for a safely skipped job", () => {
    expect(isSkippedCronResponse(409, { status: "SKIPPED" })).toBe(true);
    expect(isSkippedCronResponse(409, { success: false, data: { status: "SKIPPED" } })).toBe(true);
  });
  it("keeps genuine conflicts and errors visible", () => {
    expect(isSkippedCronResponse(409, { error: "conflict" })).toBe(false);
    expect(isSkippedCronResponse(500, { status: "FAILED" })).toBe(false);
  });
});
