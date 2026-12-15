import type { AiHistoryMessage } from "./history";
import type { RequestAnalysis } from "./request-analysis";
import { normalizeAiText } from "./scope-policy";

const SOURCE_NAMES: Record<string, readonly string[]> = {
  customer: ["khách hàng", "customer"], task: ["công việc", "task"],
  contract: ["hợp đồng", "contract"], invoice: ["hóa đơn", "công nợ", "invoice"],
  payment: ["thu tiền", "thanh toán", "payment"], employee: ["nhân viên", "nhân sự", "employee"],
  attendance: ["chấm công", "bảng công", "attendance"],
  leave_request: ["nghỉ phép", "leave"], remote_work_request: ["làm việc từ xa", "remote"],
  lead: ["cơ hội", "khách hàng tiềm năng", "lead"], contact: ["liên hệ", "contact"],
  customer_onboarding: ["tiếp nhận", "onboarding"], service_catalog: ["danh mục dịch vụ"],
  customer_service: ["dịch vụ khách hàng"], contract_service_item: ["hạng mục hợp đồng"],
  task_checklist: ["checklist"], task_template: ["SOP", "quy trình mẫu"], task_revert: ["lịch sử trả lại"],
};

/** The model resolves meaning; this small deterministic check only prevents
 * picking an arbitrary chart source when several actual tables are available.
 * It never decides scope or grants permissions. Unknown wording asks, not denies. */
export function clarifyAmbiguousChartReference(
  message: string, history: AiHistoryMessage[], analysis: RequestAnalysis,
): RequestAnalysis {
  if (analysis.scope !== "in_scope" || analysis.intent !== "visualize") return analysis;
  const sources = history.flatMap((item) => {
    if (item.role !== "assistant" || !item.id || !item.groundedData || typeof item.groundedData !== "object") return [];
    const data = item.groundedData as Record<string, unknown>;
    // A rendered chart is not another independent table to choose from.
    if (data.visualization || typeof data.resource !== "string") return [];
    return [{ id: item.id, resource: data.resource, queryPlan: data.queryPlan }];
  });
  if (sources.length < 2) return analysis;
  const text = normalizeAiText(message);
  const matching = sources.filter((source, index) => {
    const ordinal = index + 1;
    if (` ${text} `.includes(` ${normalizeAiText(source.id)} `)
      || [`bang ${ordinal}`, `bang so ${ordinal}`, `bang thu ${ordinal}`, `bang${ordinal}`]
        .some((name) => ` ${text} `.includes(` ${name} `))) return true;
    const sameResource = sources.filter((item) => item.resource === source.resource);
    const named = (SOURCE_NAMES[source.resource] ?? [source.resource])
      .some((name) => ` ${text} `.includes(` ${normalizeAiText(name)} `));
    if (sameResource.length === 1) return named;
    const plan = source.queryPlan as Record<string, unknown> | undefined;
    return named && typeof plan?.period === "string" && text.includes(normalizeAiText(plan.period));
  });
  if (matching.length === 1 && matching[0].id === analysis.referenceMessageId) return analysis;
  const labels = sources.map((source, index) => `bảng ${index + 1} (${SOURCE_NAMES[source.resource]?.[0] ?? source.resource})`);
  return { ...analysis, scope: "unclear", referenceMessageId: null,
    clarification: `Bạn muốn vẽ ${labels.join(" hay ")}? Hãy nêu tên hoặc số thứ tự bảng.`.slice(0, 400) };
}
