import { createHash } from "node:crypto";
import { AiProviderRequestError, parseRetryAfterMs } from "./provider-error";
import { delayAiRetry, throwIfAiCancelled, waitForAiOperation } from "./cancellation";

export type AiProviderWait = (milliseconds: number) => void;

/** Groq reset headers use durations (for example 1m2.5s), not HTTP dates. */
export function parseRateLimitDuration(value: string | null): number | undefined {
  if (!value) return undefined;
  const text = value.trim();
  const matches = [...text.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h|d)/g)];
  if (!matches.length || matches.map((item) => item[0]).join("") !== text) return undefined;
  const units: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
  const ms = matches.reduce((sum, item) => sum + Number(item[1]) * units[item[2]], 0);
  return Number.isFinite(ms) ? Math.ceil(ms) : undefined;
}

function numericHeader(headers: Headers, name: string): number | undefined {
  const text = headers.get(name);
  if (text === null || !/^\d+(?:\.\d+)?$/.test(text)) return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
}

/** Estimate only for pacing, NOT for billing or rejecting/truncating a prompt.
 * Include schemas/history and the requested completion reserve. Headers are authoritative. */
export function estimateProviderTokenReservation(body: unknown): number {
  if (!body || typeof body !== "object") return 0;
  const record = body as Record<string, unknown>;
  const input = JSON.stringify({ messages: record.messages, tools: record.tools, response_format: record.response_format });
  const completion = Number(record.max_completion_tokens ?? record.max_tokens ?? 0);
  return Math.ceil(input.length / 2.5) + 128 + (Number.isFinite(completion) ? Math.max(0, completion) : 0);
}

/** Serialize one configured Groq key/model within a server process, across chat rounds.
 * Other processes/organization clients remain governed by upstream 429 + Retry-After. */
export class GroqRateLimitGate {
  private tail: Promise<void> = Promise.resolve();
  private tokenLimit?: number;
  private tokenRemaining?: number;
  private tokenResetAt = 0;
  private tokenObservedAt = 0;
  private requestRemaining?: number;
  private requestResetAt = 0;
  private cooldownUntil = 0;

  observe(response: Response): void {
    const now = Date.now();
    const headers = response.headers;
    const limit = numericHeader(headers, "x-ratelimit-limit-tokens");
    const remaining = numericHeader(headers, "x-ratelimit-remaining-tokens");
    if (limit !== undefined && limit > 0) this.tokenLimit = limit;
    if (remaining !== undefined) {
      this.tokenRemaining = remaining;
      this.tokenObservedAt = now;
      this.tokenResetAt = now + (parseRateLimitDuration(headers.get("x-ratelimit-reset-tokens")) ?? 60_000);
    }
    const requests = numericHeader(headers, "x-ratelimit-remaining-requests");
    if (requests !== undefined) {
      this.requestRemaining = requests;
      this.requestResetAt = now + (parseRateLimitDuration(headers.get("x-ratelimit-reset-requests")) ?? 86_400_000);
    }
    if (response.status === 429) {
      const reset = this.requestRemaining === 0 ? this.requestResetAt : this.tokenResetAt;
      this.cooldownUntil = Math.max(this.cooldownUntil, now + (parseRetryAfterMs(headers.get("retry-after"), now) ?? (Math.max(0, reset - now) || 60_000)));
    }
  }

  recordFailure(error: unknown): void {
    if (!(error instanceof AiProviderRequestError) || error.upstreamStatus !== 429) return;
    if (error.rateLimitKind === "request_too_large") { this.cooldownUntil = 0; return; }
    const now = Date.now();
    this.cooldownUntil = Math.max(this.cooldownUntil,
      now + (error.retryAfterMs ?? (Math.max(0, this.cooldownUntil - now) || 60_000)));
  }

  private refillRate(): number {
    if (this.tokenLimit === undefined || this.tokenRemaining === undefined) return 0;
    const elapsed = this.tokenResetAt - this.tokenObservedAt;
    return elapsed > 0 && this.tokenRemaining < this.tokenLimit
      ? (this.tokenLimit - this.tokenRemaining) / elapsed : this.tokenLimit / 60_000;
  }

  private availableTokens(now: number): number | undefined {
    if (this.tokenLimit === undefined || this.tokenRemaining === undefined) return undefined;
    return Math.min(this.tokenLimit, this.tokenRemaining + Math.max(0, now - this.tokenObservedAt) * this.refillRate());
  }

  async run<T>(reservation: number, signal: AbortSignal | undefined, onWait: AiProviderWait | undefined, operation: () => Promise<T>): Promise<T> {
    throwIfAiCancelled(signal);
    const predecessor = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>((resolve) => { release = resolve; });
    let entered = false;
    try {
      await waitForAiOperation(predecessor, signal);
      entered = true;
      throwIfAiCancelled(signal);
      const now = Date.now();
      if (now >= this.requestResetAt) this.requestRemaining = undefined;
      const available = this.availableTokens(now);
      // Cap pacing at one full bucket; only the API may reject an oversized request.
      const needed = Math.min(reservation, this.tokenLimit ?? reservation);
      const tokenWait = available !== undefined && needed > available
        ? Math.ceil((needed - available) / this.refillRate()) : 0;
      const requestWait = this.requestRemaining === 0 ? this.requestResetAt - now : 0;
      const wait = Math.max(0, tokenWait, requestWait, this.cooldownUntil - now);
      if (wait > 60_000) throw new AiProviderRequestError("Groq", 429, "rate_limit_exceeded", {
        errorOrigin: "cooldown",
        retryAfterMs: wait, rateLimitKind: requestWait > 60_000 ? "quota" : "tokens",
      });
      if (wait > 0) { onWait?.(wait); await delayAiRetry(wait, signal); }
      throwIfAiCancelled(signal);
      const at = Date.now();
      const balance = this.availableTokens(at);
      if (balance !== undefined && this.tokenLimit !== undefined) {
        const rate = this.refillRate();
        this.tokenRemaining = Math.max(0, balance - reservation);
        this.tokenObservedAt = at;
        this.tokenResetAt = at + Math.ceil((this.tokenLimit - this.tokenRemaining) / rate);
      }
      if (this.requestRemaining !== undefined) this.requestRemaining = Math.max(0, this.requestRemaining - 1);
      try { return await operation(); }
      catch (error) { this.recordFailure(error); throw error; }
    } finally {
      // A cancelled waiter must not let the following request bypass an active predecessor.
      if (entered) release(); else void predecessor.then(release);
    }
  }
}

const groqGates = new Map<string, GroqRateLimitGate>();
export function getGroqRateLimitGate(apiKey: string, model: string): GroqRateLimitGate {
  const key = createHash("sha256").update(`${apiKey}\0${model}`).digest("hex");
  let gate = groqGates.get(key);
  if (!gate) {
    // Configured provider keys are few. Bound the map without retaining plaintext keys.
    if (groqGates.size >= 128) groqGates.delete(groqGates.keys().next().value!);
    gate = new GroqRateLimitGate(); groqGates.set(key, gate);
  }
  return gate;
}
