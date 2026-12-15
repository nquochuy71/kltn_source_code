import { runLocalToolEvaluation, LOCAL_TOOL_EVALUATION_CASES } from "../src/modules/ai/local-evaluation";
import { createOpenAiCompatibleProvider } from "../src/modules/ai/provider";

function readLimit(): number {
  const raw = process.argv.find((argument) => argument.startsWith("--limit="))?.split("=")[1];
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : LOCAL_TOOL_EVALUATION_CASES.length;
}

function readCaseNames(): Set<string> | null {
  const raw = process.argv.find((argument) => argument.startsWith("--case="))?.split("=")[1];
  if (!raw) return null;
  const names = raw.split(",").map((name) => name.trim()).filter(Boolean);
  return names.length > 0 ? new Set(names) : null;
}

async function main(): Promise<void> {
  const endpoint = `${(process.env.AI_OLLAMA_ENDPOINT || "http://127.0.0.1:11434").replace(/\/+$/, "")}/v1/chat/completions`;
  const model = process.env.AI_OLLAMA_MODEL || "kltn-ai";
  const provider = createOpenAiCompatibleProvider(model, "ollama", endpoint, "Ollama Local", "ollama");
  const selectedNames = readCaseNames();
  const selectedCases = selectedNames
    ? LOCAL_TOOL_EVALUATION_CASES.filter((testCase) => selectedNames.has(testCase.name))
    : LOCAL_TOOL_EVALUATION_CASES;
  const cases = selectedCases.slice(0, readLimit());
  const results = await runLocalToolEvaluation(provider, cases);

  for (const result of results) {
    const args = result.actualArgs ? ` args=${JSON.stringify(result.actualArgs)}` : "";
    process.stdout.write(
      `${result.passed ? "PASS" : "FAIL"} ${result.name} (${result.latencyMs}ms): ${result.detail}${args}\n`,
    );
  }

  const passed = results.filter((result) => result.passed).length;
  const averageLatency = results.length
    ? Math.round(results.reduce((total, result) => total + result.latencyMs, 0) / results.length)
    : 0;
  process.stdout.write(`\nLocal tool evaluation: ${passed}/${results.length}; average latency=${averageLatency}ms\n`);
  if (passed !== results.length) process.exitCode = 1;
}

void main();
