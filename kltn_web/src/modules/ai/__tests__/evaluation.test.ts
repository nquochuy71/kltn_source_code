import { describe, expect, it } from "vitest";
import { runDeterministicAiEvaluation, summarizeAiEvaluation } from "../evaluation";

describe("AI evaluation harness", () => {
  it("đạt toàn bộ bộ kiểm tra nền tảng", () => {
    const results = runDeterministicAiEvaluation();
    expect(summarizeAiEvaluation(results)).toMatchObject({ failed: 0, score: 1 });
  });
});
