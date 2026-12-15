export const AI_PROVIDER_NAMES = [
  "OLLAMA",
  "GROQ",
  "OPENROUTER",
  "GEMINI",
  "OPENAI",
] as const;

export type AiProviderName = (typeof AI_PROVIDER_NAMES)[number];

export type AiProviderCatalogItem = {
  name: string;
  shortName: string;
  kind: "local" | "cloud";
  badge: string;
  recommendation: string;
};

export type AiChatProviderOption = AiProviderCatalogItem & {
  provider: AiProviderName;
  model: string;
};

export const AI_PROVIDER_CATALOG: Record<AiProviderName, AiProviderCatalogItem> = {
  OLLAMA: {
    name: "Ollama Local",
    shortName: "Qwen Local",
    kind: "local",
    badge: "Nội bộ",
    recommendation: "Phù hợp tra cứu và câu hỏi nghiệp vụ đơn giản, ưu tiên bảo mật dữ liệu.",
  },
  GROQ: {
    name: "Groq (LPU)",
    shortName: "Groq",
    kind: "cloud",
    badge: "Tốc độ cao",
    recommendation: "Phù hợp truy vấn thường ngày và tool calling cần phản hồi nhanh.",
  },
  OPENROUTER: {
    name: "Inkling Small",
    shortName: "Inkling",
    kind: "cloud",
    badge: "Lý luận",
    recommendation: "Phù hợp yêu cầu nhiều bước và tổng hợp nội dung dài.",
  },
  GEMINI: {
    name: "Google Gemini",
    shortName: "Gemini",
    kind: "cloud",
    badge: "Đa năng",
    recommendation: "Khuyến nghị cho dashboard, JSON lớn và tác vụ phân tích phức tạp.",
  },
  OPENAI: {
    name: "OpenAI",
    shortName: "OpenAI",
    kind: "cloud",
    badge: "Nâng cao",
    recommendation: "Phù hợp lập kế hoạch nhiều bước và tác vụ cấu trúc phức tạp.",
  },
};

export function isAiProviderName(value: unknown): value is AiProviderName {
  return typeof value === "string" && AI_PROVIDER_NAMES.includes(value as AiProviderName);
}
