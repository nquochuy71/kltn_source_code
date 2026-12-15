import { createHash } from "node:crypto";
import { AiProviderRequestError, type AiProviderRetryMetadata, type AiQuotaLimit } from "./provider-error";
import { delayAiRetry, throwIfAiCancelled, waitForAiOperation } from "./cancellation";
import type { AiProviderWait } from "./provider-rate-limit";

/** Gemini TPM counts input, not the requested output reserve. Only an estimate
 * for pacing; never used to trim a prompt, reject it, or report billed usage. */
export function estimateGeminiInputTokens(body: unknown): number {
  if (!body || typeof body !== "object") return 0;
  const value = body as Record<string, unknown>;
  return Math.ceil(JSON.stringify({ system: value.system_instruction, contents: value.contents,
    tools: value.tools, toolConfig: value.toolConfig }).length / 2.5) + 128;
}

/** Quota is project-wide; this in-process key/model gate cannot see other keys
 * or clients in the project. Learn only numeric limits actually returned by Google. */
export class GeminiRateLimitGate {
  private tail: Promise<void> = Promise.resolve();
  private cooldownUntil = 0;
  private limits: AiQuotaLimit[] = [];
  private reservations: Array<{ at: number; tokens: number }> = [];
  private active?: { at: number; tokens: number };
  private quotaCooldown?: {
    until: number;
    code: string | number | null;
    metadata: AiProviderRetryMetadata;
  };

  observeUsage(inputTokens: number): void {
    if (this.active && Number.isFinite(inputTokens) && inputTokens > 0) this.active.tokens = inputTokens;
  }

  private recordFailure(error: unknown): void {
    if (!(error instanceof AiProviderRequestError) || error.upstreamStatus !== 429) return;
    if (error.rateLimitKind === "quota") {
      // Remember only an actual provider hint. Never invent a daily reset or
      // create an indefinite lock for unavailable quota without a retry delay.
      const retryAfterMs = error.retryAfterMs;
      const until = retryAfterMs === undefined ? NaN : Date.now() + retryAfterMs;
      if (retryAfterMs !== undefined && retryAfterMs > 0 && Number.isFinite(until)) {
        this.quotaCooldown = { until, code: error.upstreamCode, metadata: {
          rateLimitKind: "quota",
          quotaUnavailable: error.quotaUnavailable,
          ...(error.quotaLimits ? { quotaLimits: error.quotaLimits.map((hint) => ({ ...hint })) } : {}),
        } };
      }
      return;
    }
    // One oversized request must not block unrelated smaller ones.
    if (error.rateLimitKind === "request_too_large") return;
    const learned = new Map<AiQuotaLimit["unit"], AiQuotaLimit>();
    for (const hint of error.quotaLimits ?? []) {
      if (!(hint.limit > 0) || hint.windowMs !== 60_000) continue;
      const existing = learned.get(hint.unit);
      if (!existing || hint.limit < existing.limit) learned.set(hint.unit, hint);
    }
    if (learned.size) this.limits = [
      ...this.limits.filter((hint) => !learned.has(hint.unit)), ...learned.values(),
    ];
    this.cooldownUntil = Math.max(this.cooldownUntil, Date.now() + (error.retryAfterMs ?? 60_000));
  }

  private assertQuotaReady(recheckQuota: boolean): void {
    if (!this.quotaCooldown) return;
    const remaining = this.quotaCooldown.until - Date.now();
    if (remaining <= 0) { this.quotaCooldown = undefined; return; }
    if (recheckQuota) return;
    throw new AiProviderRequestError("Gemini", 429, this.quotaCooldown.code, {
      ...this.quotaCooldown.metadata, retryAfterMs: remaining, errorOrigin: "cooldown",
    });
  }

  private requiredWait(tokens: number): { delay: number; kind?: "tokens" | "requests" } {
    const now = Date.now();
    let delay = Math.max(0, this.cooldownUntil - now);
    let kind: "tokens" | "requests" | undefined;
    this.reservations = this.reservations.filter((item) => item.at + 60_000 > now);
    for (const hint of this.limits) {
      const needed = hint.unit === "requests" ? 1 : Math.min(tokens, hint.limit);
      let used = this.reservations.reduce((sum, item) => sum + (hint.unit === "requests" ? 1 : item.tokens), 0);
      if (used + needed <= hint.limit) continue;
      for (const item of this.reservations) {
        used -= hint.unit === "requests" ? 1 : item.tokens;
        if (used + needed <= hint.limit) {
          const wait = Math.max(0, item.at + hint.windowMs - now);
          if (wait > delay) { delay = wait; kind = hint.unit; }
          break;
        }
      }
    }
    return { delay, kind };
  }

  async run<T>(tokens: number, signal: AbortSignal | undefined, onWait: AiProviderWait | undefined, operation: () => Promise<T>, options: { recheckQuota?: boolean } = {}): Promise<T> {
    throwIfAiCancelled(signal);
    this.assertQuotaReady(options.recheckQuota === true);
    const predecessor = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>((resolve) => { release = resolve; });
    let entered = false;
    try {
      await waitForAiOperation(predecessor, signal);
      entered = true;
      throwIfAiCancelled(signal);
      // A predecessor may have learned the hard quota after this call queued.
      this.assertQuotaReady(options.recheckQuota === true);
      const { delay, kind } = this.requiredWait(tokens);
      if (delay > 60_000) throw new AiProviderRequestError("Gemini", 429, 429, { retryAfterMs: delay, rateLimitKind: kind, errorOrigin: "cooldown" });
      if (delay > 0) { onWait?.(delay); await delayAiRetry(delay, signal); }
      throwIfAiCancelled(signal);
      this.active = { at: Date.now(), tokens };
      this.reservations.push(this.active);
      try {
        const result = await operation();
        // An authenticated connection recheck can confirm an externally raised
        // quota before the original hint expires. Minute pacing remains intact.
        if (options.recheckQuota) this.quotaCooldown = undefined;
        return result;
      }
      catch (error) { this.recordFailure(error); throw error; }
    } finally {
      if (entered) { this.active = undefined; release(); }
      else void predecessor.then(release);
    }
  }
}

const gates = new Map<string, GeminiRateLimitGate>();
export function getGeminiRateLimitGate(apiKey: string, model: string): GeminiRateLimitGate {
  const key = createHash("sha256").update(`${apiKey}\0${model}`).digest("hex");
  let gate = gates.get(key);
  if (!gate) {
    if (gates.size >= 128) gates.delete(gates.keys().next().value!);
    gate = new GeminiRateLimitGate(); gates.set(key, gate);
  }
  return gate;
}
