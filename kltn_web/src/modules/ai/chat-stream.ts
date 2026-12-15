import type { AiChatResponse } from "./schema";

export type AiChatActivity =
  | "erp_query"
  | "report_export"
  | "knowledge_search"
  | "dashboard_prepare"
  | "business_processing";

export type AiChatStreamEvent =
  | { type: "accepted"; conversationId: string }
  | { type: "status"; message: string }
  | { type: "tool_start"; activity: AiChatActivity }
  | { type: "tool_end"; activity: AiChatActivity }
  | { type: "token"; delta: string }
  | { type: "done"; data: AiChatResponse }
  | { type: "error"; message: string };

export type AiChatProgressSink = (event: Exclude<AiChatStreamEvent, { type: "done" | "error" }>) => void;

const ACTIVITY_MESSAGES: Record<AiChatActivity, { start: string; end: string }> = {
  erp_query: {
    start: "Đang truy vấn dữ liệu ERP…",
    end: "Đã nhận dữ liệu ERP.",
  },
  report_export: {
    start: "Đang tạo tệp…",
    end: "Đã tạo xong tệp.",
  },
  knowledge_search: {
    start: "Đang tìm tài liệu hướng dẫn…",
    end: "Đã tìm xong tài liệu hướng dẫn.",
  },
  dashboard_prepare: {
    start: "Đang chuẩn bị dashboard…",
    end: "Đã chuẩn bị xong dashboard.",
  },
  business_processing: {
    start: "Đang xử lý nghiệp vụ…",
    end: "Đã xử lý xong nghiệp vụ.",
  },
};

export function getAiActivityMessage(
  activity: AiChatActivity,
  phase: "start" | "end",
): string {
  return ACTIVITY_MESSAGES[activity][phase];
}
