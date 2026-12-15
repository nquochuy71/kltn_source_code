import "server-only";

import type { TaskStatus } from "@prisma/client";
import { z } from "zod";
import type { Actor } from "@/lib/actor";
import { AppError } from "@/lib/errors";
import { getMyWorkData } from "@/modules/ops/service";
import { getConfiguredAiProvider, type AiProvider } from "./provider";
import type { AiProviderName } from "./provider-catalog";
import { getAiProviderSettings } from "./settings";

const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 3_600_000;
const MAX_PRIORITY_ITEMS = 5;
const GEMINI_PRIORITY_OUTPUT_TOKENS = 4096;
const TERMINAL_STATUSES = new Set<TaskStatus>(["DONE", "SUBMITTED"]);
const VIETNAMESE_CHARACTER_PATTERN = /[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/iu;

export type WorkPriorityAction =
  | "WORK_NEXT"
  | "PAUSE_AND_RETURN_LATER"
  | "WAIT_REVIEW"
  | "FOLLOW_UP_DOCUMENTS"
  | "FOLLOW_UP_STUCK"
  | "WAIT_UNLOCK";

export type WorkPriorityTaskInput = {
  id: string;
  templateId?: string | null;
  title: string;
  templateCode?: string | null;
  status: TaskStatus | string;
  phase: number;
  dueAt: string | null;
  benchmarkHours: number | null;
  actualHours: number | null;
  startedAt: string | null;
  completedAt: string | null;
  pausedAt?: string | null;
  pausedSeconds?: number | null;
  waitStartedAt?: string | null;
  stuckAt?: string | null;
  isLocked?: boolean;
  isGate?: boolean;
  requiresReview?: boolean;
  prerequisiteTemplateId?: string | null;
  reviewerName?: string | null;
  customerId?: string | null;
  customerName?: string | null;
  revertReason?: string | null;
  reverts?: Array<{ id: string }>;
};

export type WorkPriorityCandidate = {
  rank: number;
  taskId: string;
  title: string;
  code: string | null;
  customerId: string | null;
  customerName: string | null;
  status: TaskStatus;
  phase: number;
  dueAt: string | null;
  daysRemaining: number | null;
  dueLabel: string;
  benchmarkHours: number | null;
  actualHours: number | null;
  isOverBenchmark: boolean;
  revertCount: number;
  waitingDays: number | null;
  stuckHours: number | null;
  reviewerName: string | null;
  isLocked: boolean;
  prerequisiteTitle: string | null;
  blockedTaskCount: number;
  activeTimerCount: number;
  action: WorkPriorityAction;
  score: number;
};

export type WorkPriorityRow = WorkPriorityCandidate & {
  aiReason: string;
};

export type WorkPriorityAnalysisResult = {
  rows: WorkPriorityRow[];
  provider: string;
  model: string;
  fallbackFromProvider: string | null;
  fallbackFromModel: string | null;
  analyzedAt: string;
};

type PriorityProvider = Pick<AiProvider, "name" | "model" | "generate">;

export type WorkPriorityProviderProgress = {
  provider: string;
  model: string;
  fallbackFromProvider: string | null;
  fallbackFromModel: string | null;
};

const AiPriorityResponseSchema = z.object({
  analyses: z.array(z.object({
    taskId: z.string().min(1),
    reason: z.string().trim().min(1).max(420).refine(
      (value) => VIETNAMESE_CHARACTER_PATTERN.test(value),
      "Nhận định phải được viết bằng tiếng Việt có dấu.",
    ),
  })).min(1).max(MAX_PRIORITY_ITEMS),
});

function vnDayIndex(value: Date): number {
  return Math.floor((value.getTime() + VN_OFFSET_MS) / DAY_MS);
}

function calendarDaysBetween(from: Date, to: Date): number {
  return vnDayIndex(to) - vnDayIndex(from);
}

function dueLabel(daysRemaining: number | null): string {
  if (daysRemaining === null) return "Chưa có hạn";
  if (daysRemaining < 0) return `Quá hạn ${Math.abs(daysRemaining)} ngày`;
  if (daysRemaining === 0) return "Đến hạn hôm nay";
  return `Còn ${daysRemaining} ngày`;
}

function dateValue(value: string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function statusValue(value: string): TaskStatus {
  return value as TaskStatus;
}

function elapsedWorkHours(task: WorkPriorityTaskInput, now: Date): number | null {
  if (task.actualHours !== null) return task.actualHours;
  const startedAt = dateValue(task.startedAt);
  if (!startedAt) return null;

  const stoppedAt = dateValue(task.pausedAt) ?? now;
  const elapsedSeconds = Math.max(
    0,
    (stoppedAt.getTime() - startedAt.getTime()) / 1_000 - (task.pausedSeconds ?? 0),
  );
  return Math.round((elapsedSeconds / 3_600) * 100) / 100;
}

function baseScore(input: {
  status: TaskStatus;
  daysRemaining: number | null;
  benchmarkHours: number | null;
  isOverBenchmark: boolean;
  revertCount: number;
  waitingDays: number | null;
  stuckHours: number | null;
  isLocked: boolean;
  blockedTaskCount: number;
  phase: number;
}): number {
  let score = 0;

  if (input.daysRemaining !== null) {
    if (input.daysRemaining < 0) score += 1_000 + Math.min(Math.abs(input.daysRemaining), 90) * 5;
    else if (input.daysRemaining === 0) score += 850;
    else if (input.daysRemaining <= 3) score += 650;
    else if (input.daysRemaining <= 7) score += 450;
    else if (input.daysRemaining <= 14) score += 250;
    else score += Math.max(0, 80 - input.daysRemaining);
  }

  if (input.status === "STUCK") score += 900 + Math.min(input.stuckHours ?? 0, 48) * 5;
  else if (input.status === "WAITING_DOCS") score += 420 + Math.min(input.waitingDays ?? 0, 30) * 10;
  else if (input.status === "IN_PROGRESS") score += 300;
  else if (input.status === "TODO") score += 220;
  else if (input.status === "REVIEW") {
    score += 150 + Math.min(input.waitingDays ?? 0, 30) * 20;
    if ((input.waitingDays ?? 0) >= 7) score += 350;
  }

  if (input.isOverBenchmark) score += 100;
  score += input.revertCount * 120;
  score += input.blockedTaskCount * 160;
  score += Math.max(0, 30 - input.phase * 5);
  if (input.benchmarkHours !== null && input.benchmarkHours <= 0.5) score += 50;
  if (input.isLocked) score -= 1_200;
  return score;
}

function compareNullableNumber(left: number | null, right: number | null): number {
  return (left ?? Number.MAX_SAFE_INTEGER) - (right ?? Number.MAX_SAFE_INTEGER);
}

export function rankWorkPriorityTasks(
  tasks: WorkPriorityTaskInput[],
  now = new Date(),
): WorkPriorityCandidate[] {
  const openTasks = tasks.filter((task) => !TERMINAL_STATUSES.has(statusValue(task.status)));
  if (openTasks.length === 0) return [];

  const taskByTemplateId = new Map(
    tasks
      .filter((task) => Boolean(task.templateId))
      .map((task) => [task.templateId as string, task]),
  );

  const activeTasks = openTasks.filter(
    (task) => task.status === "IN_PROGRESS" && Boolean(task.startedAt) && !task.pausedAt,
  );
  const preferredActiveTask = [...activeTasks].sort((left, right) => {
    const leftDue = dateValue(left.dueAt);
    const rightDue = dateValue(right.dueAt);
    const dueComparison = compareNullableNumber(
      leftDue ? calendarDaysBetween(now, leftDue) : null,
      rightDue ? calendarDaysBetween(now, rightDue) : null,
    );
    if (dueComparison !== 0) return dueComparison;
    return compareNullableNumber(left.benchmarkHours, right.benchmarkHours);
  })[0];

  const prepared = openTasks.map((task) => {
    const status = statusValue(task.status);
    const dueAt = dateValue(task.dueAt);
    const completedAt = dateValue(task.completedAt);
    const waitStartedAt = dateValue(task.waitStartedAt);
    const stuckAt = dateValue(task.stuckAt);
    const prerequisite = task.prerequisiteTemplateId
      ? taskByTemplateId.get(task.prerequisiteTemplateId)
      : undefined;
    const prerequisiteIncomplete = Boolean(
      prerequisite && !TERMINAL_STATUSES.has(statusValue(prerequisite.status)),
    );
    const isLocked = Boolean(task.isLocked) || prerequisiteIncomplete;
    const daysRemaining = dueAt ? calendarDaysBetween(now, dueAt) : null;
    const waitingDays = status === "REVIEW" && completedAt
      ? Math.max(0, calendarDaysBetween(completedAt, now))
      : status === "WAITING_DOCS" && waitStartedAt
        ? Math.max(0, calendarDaysBetween(waitStartedAt, now))
        : null;
    const stuckHours = status === "STUCK" && stuckAt
      ? Math.max(0, Math.floor((now.getTime() - stuckAt.getTime()) / 3_600_000))
      : null;
    const blockedTaskCount = task.isGate && !isLocked
      ? openTasks.filter((candidate) => (
          (Boolean(candidate.isLocked) && candidate.phase > task.phase)
          || candidate.prerequisiteTemplateId === task.templateId
        )).length
      : 0;
    const actualHours = elapsedWorkHours(task, now);
    const isOverBenchmark = actualHours !== null
      && task.benchmarkHours !== null
      && task.benchmarkHours > 0
      && actualHours > task.benchmarkHours * 1.2;
    const revertCount = Math.max(task.reverts?.length ?? 0, task.revertReason ? 1 : 0);
    let action: WorkPriorityAction = "WORK_NEXT";
    if (isLocked) action = "WAIT_UNLOCK";
    else if (status === "STUCK") action = "FOLLOW_UP_STUCK";
    else if (status === "WAITING_DOCS") action = "FOLLOW_UP_DOCUMENTS";
    else if (status === "REVIEW") action = "WAIT_REVIEW";
    else if (activeTasks.length > 1 && task.id !== preferredActiveTask?.id) action = "PAUSE_AND_RETURN_LATER";

    let score = baseScore({
      status,
      daysRemaining,
      benchmarkHours: task.benchmarkHours,
      isOverBenchmark,
      revertCount,
      waitingDays,
      stuckHours,
      isLocked,
      blockedTaskCount,
      phase: task.phase,
    });
    if (activeTasks.length > 1 && task.id === preferredActiveTask?.id) score += 120;
    if (action === "PAUSE_AND_RETURN_LATER") score -= 20;

    return {
      rank: 0,
      taskId: task.id,
      title: task.title,
      code: task.templateCode ?? null,
      customerId: task.customerId ?? null,
      customerName: task.customerName ?? null,
      status,
      phase: task.phase,
      dueAt: task.dueAt,
      daysRemaining,
      dueLabel: dueLabel(daysRemaining),
      benchmarkHours: task.benchmarkHours,
      actualHours,
      isOverBenchmark,
      revertCount,
      waitingDays,
      stuckHours,
      reviewerName: task.reviewerName ?? null,
      isLocked,
      prerequisiteTitle: prerequisiteIncomplete ? prerequisite?.title ?? null : null,
      blockedTaskCount,
      activeTimerCount: activeTasks.length,
      action,
      score,
    } satisfies WorkPriorityCandidate;
  });

  return prepared
    .sort((left, right) => (
      right.score - left.score
      || compareNullableNumber(left.daysRemaining, right.daysRemaining)
      || compareNullableNumber(left.benchmarkHours, right.benchmarkHours)
      || left.title.localeCompare(right.title, "vi")
    ))
    .slice(0, MAX_PRIORITY_ITEMS)
    .map((item, index) => ({ ...item, rank: index + 1 }));
}

export async function getMyWorkPriorityCandidates(input: {
  actor: Actor;
  period?: string;
  categoryId?: string;
  now?: Date;
}): Promise<WorkPriorityCandidate[]> {
  const workData = await getMyWorkData(input.actor, input.period, input.categoryId);
  return rankWorkPriorityTasks(workData.tasks, input.now ?? new Date());
}

function extractJsonObject(text: string): unknown {
  const normalized = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const start = normalized.indexOf("{");
  const end = normalized.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("AI không trả về JSON hợp lệ.");
  return JSON.parse(normalized.slice(start, end + 1)) as unknown;
}

function buildPrompt(candidates: WorkPriorityCandidate[]): string {
  return [
    "Viết nhận định ngắn cho danh sách công việc đã được backend xếp hạng dưới đây.",
    "Thứ tự rank là quyết định của backend: không được đổi thứ tự, không thêm hoặc bỏ task.",
    "Chỉ sử dụng dữ kiện được cung cấp; không tự suy diễn task đang khóa nếu isLocked=false.",
    "Mỗi reason gồm tối đa 2 câu tiếng Việt có dấu, giải thích vì sao nên làm hoặc theo dõi task ở vị trí đó.",
    "Nếu action=PAUSE_AND_RETURN_LATER, phải nói rõ nên tạm dừng để tránh nhiều bộ đếm chạy đồng thời.",
    "Nếu action=WAIT_REVIEW, phải nói rõ người dùng đang chờ reviewer và không thể tự phê duyệt.",
    "Nếu action=WAIT_UNLOCK, phải nói rõ backend đang khóa task bởi quy trình SOP.",
    "Không dùng Markdown. Trả về JSON đúng dạng: {\"analyses\":[{\"taskId\":\"...\",\"reason\":\"...\"}]}",
    JSON.stringify(candidates.map((candidate) => ({
      rank: candidate.rank,
      taskId: candidate.taskId,
      title: candidate.title,
      status: candidate.status,
      phase: candidate.phase,
      dueLabel: candidate.dueLabel,
      benchmarkHours: candidate.benchmarkHours,
      actualHours: candidate.actualHours,
      isOverBenchmark: candidate.isOverBenchmark,
      revertCount: candidate.revertCount,
      waitingDays: candidate.waitingDays,
      stuckHours: candidate.stuckHours,
      reviewerName: candidate.reviewerName,
      isLocked: candidate.isLocked,
      prerequisiteTitle: candidate.prerequisiteTitle,
      blockedTaskCount: candidate.blockedTaskCount,
      activeTimerCount: candidate.activeTimerCount,
      action: candidate.action,
    }))),
  ].join("\n\n");
}

async function requestAiReasons(
  provider: PriorityProvider,
  candidates: WorkPriorityCandidate[],
): Promise<Map<string, string>> {
  const result = await provider.generate({
    systemPrompt: [
      "Bạn là chuyên viên điều phối công việc của công ty dịch vụ kế toán thuế Việt Nam.",
      "Backend là nguồn sự thật duy nhất về trạng thái, thời hạn, cửa khóa và thứ tự ưu tiên.",
      "Bạn chỉ giải thích ngắn gọn bằng tiếng Việt có dấu và luôn trả về JSON hợp lệ.",
    ].join(" "),
    message: buildPrompt(candidates),
    domain: "tasks",
    intent: "DATA_QUERY",
    allowedDomainLabels: ["Vận hành & Công việc"],
    ...(provider.name === "gemini" ? {
      maxOutputTokens: GEMINI_PRIORITY_OUTPUT_TOKENS,
      preferLowGeminiThinking: true,
    } : {}),
  });
  if (!result.text) throw new Error("AI không trả về nội dung.");

  const parsed = AiPriorityResponseSchema.parse(extractJsonObject(result.text));
  const requestedIds = new Set(candidates.map((candidate) => candidate.taskId));
  const reasons = new Map(
    parsed.analyses
      .filter((analysis) => requestedIds.has(analysis.taskId))
      .map((analysis) => [analysis.taskId, analysis.reason]),
  );
  if (reasons.size !== candidates.length) {
    throw new Error("AI không trả đủ nhận định cho các công việc được xếp hạng.");
  }
  return reasons;
}

async function notifyProviderStart(
  callback: ((progress: WorkPriorityProviderProgress) => void | Promise<void>) | undefined,
  progress: WorkPriorityProviderProgress,
): Promise<void> {
  if (callback) await callback(progress);
}

export async function generateWorkPriorityAnalysis(input: {
  candidates: WorkPriorityCandidate[];
  now?: Date;
  requestedProvider?: AiProviderName;
  provider?: PriorityProvider | null;
  fallbackProvider?: PriorityProvider | null;
  onProviderStart?: (progress: WorkPriorityProviderProgress) => void | Promise<void>;
}): Promise<WorkPriorityAnalysisResult> {
  if (input.candidates.length === 0) {
    throw new AppError("AI_WORK_PRIORITY_EMPTY", "Không có dữ liệu", 404);
  }

  let primaryProvider = input.provider ?? null;
  let fallbackProvider = input.fallbackProvider;
  if (input.provider === undefined) {
    const settings = await getAiProviderSettings().catch(() => null);
    if (settings) {
      const providerName = input.requestedProvider ?? settings.activeProvider;
      primaryProvider = await getConfiguredAiProvider(providerName).catch((error: unknown) => {
        if (input.requestedProvider && error instanceof AppError) throw error;
        return null;
      });
      if (providerName === "OPENROUTER" && settings.enabledProviders.includes("OLLAMA")) {
        fallbackProvider = await getConfiguredAiProvider("OLLAMA").catch(() => null);
      }
    }
  }
  if (!primaryProvider && fallbackProvider?.name === "ollama") {
    primaryProvider = fallbackProvider;
    fallbackProvider = null;
  }
  if (!primaryProvider) {
    throw new AppError("AI_WORK_PRIORITY_UNAVAILABLE", "AI đang gặp sự cố", 503);
  }

  await notifyProviderStart(input.onProviderStart, {
    provider: primaryProvider.name,
    model: primaryProvider.model,
    fallbackFromProvider: null,
    fallbackFromModel: null,
  });

  let selectedProvider = primaryProvider;
  let fallbackFrom: PriorityProvider | null = null;
  let reasons: Map<string, string> | null = null;
  let providerError: unknown;
  try {
    reasons = await requestAiReasons(primaryProvider, input.candidates);
  } catch (error) {
    providerError = error;
    if (fallbackProvider?.name === "ollama") {
      await notifyProviderStart(input.onProviderStart, {
        provider: fallbackProvider.name,
        model: fallbackProvider.model,
        fallbackFromProvider: primaryProvider.name,
        fallbackFromModel: primaryProvider.model,
      });
      try {
        reasons = await requestAiReasons(fallbackProvider, input.candidates);
        selectedProvider = fallbackProvider;
        fallbackFrom = primaryProvider;
      } catch (fallbackError) {
        providerError = fallbackError;
      }
    }
  }

  if (!reasons) {
    if (input.requestedProvider && providerError instanceof AppError) throw providerError;
    throw new AppError("AI_WORK_PRIORITY_FAILED", "AI đang gặp sự cố", 502);
  }

  return {
    rows: input.candidates.map((candidate) => ({
      ...candidate,
      aiReason: reasons?.get(candidate.taskId) ?? "",
    })),
    provider: selectedProvider.name,
    model: selectedProvider.model,
    fallbackFromProvider: fallbackFrom?.name ?? null,
    fallbackFromModel: fallbackFrom?.model ?? null,
    analyzedAt: (input.now ?? new Date()).toISOString(),
  };
}
