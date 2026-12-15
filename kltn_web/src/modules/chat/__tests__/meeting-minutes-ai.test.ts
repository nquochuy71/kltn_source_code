import { afterEach, expect, it, vi } from "vitest";
import { transcribeMeetingPart } from "../meeting-minutes-ai";

vi.mock("server-only", () => ({}));
vi.mock("@/modules/ai/settings", () => ({
  getAiProviderSecret: vi.fn().mockResolvedValue({ model: "gemini-test", apiKey: "test-key" }),
}));
vi.mock("@/modules/ai/cancellation", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/modules/ai/cancellation")>(),
  delayAiRetry: vi.fn().mockResolvedValue(undefined),
}));

afterEach(() => vi.unstubAllGlobals());

it("retries a temporarily overloaded Gemini request once without changing the audio", async () => {
  const send = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ transcript: "Đã thống nhất." }) }] } }],
    }));
  vi.stubGlobal("fetch", send);

  await expect(transcribeMeetingPart(Buffer.from("example"), new AbortController().signal))
    .resolves.toEqual({ transcript: "Đã thống nhất.", model: "gemini-test" });
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[0][1].body).toEqual(send.mock.calls[1][1].body);
});
