import { runDeterministicAiEvaluation, summarizeAiEvaluation } from "../src/modules/ai/evaluation";

const results = runDeterministicAiEvaluation();
const summary = summarizeAiEvaluation(results);

for (const result of results) {
  process.stdout.write(`${result.passed ? "PASS" : "FAIL"} ${result.name}: ${result.detail}\n`);
}
process.stdout.write(`\nAI evaluation: ${summary.passed}/${summary.total} (${Math.round(summary.score * 100)}%)\n`);
if (summary.failed > 0) process.exitCode = 1;
