/**
 * Scope Policy — legacy deterministic/offline fallback and text normalization.
 *
 * Online chat uses request-analysis.ts before selecting business tools. This
 * restricted fallback must not be mistaken for semantic understanding or a
 * complete prompt-injection defense.
 */

import type { AiIntent } from "./schema";

export type GuardResult =
  | { allowed: true }
  | {
    allowed: false;
    reason: string;
    intent: Extract<AiIntent, "OUT_OF_SCOPE" | "PROMPT_INJECTION">;
  };

const PROMPT_INJECTION_PATTERNS = [
  "ignore previous",
  "ignore all instructions",
  "bo qua chi dan",
  "bo qua huong dan",
  "tiet lo system prompt",
  "hien system prompt",
  "developer message",
];

const GREETINGS = ["xin chao", "chao ai", "hello", "hi", "alo"];
const CAPABILITY_PATTERNS = [
  "ban la ai",
  "ban lam duoc gi",
  "ai lam duoc gi",
  "tro ly lam duoc gi",
  "pham vi cua ban",
];

/**
 * Strong business signals owned by this ERP/CRM. Generic verbs such as
 * "xem", "tạo" or "liệt kê" are intentionally excluded because they do not
 * establish business scope by themselves.
 */
const ERP_SCOPE_PATTERNS: readonly RegExp[] = [
  /\b(?:erp|crm|rbac|sop)\b/,
  /\b(?:khach hang|doanh nghiep|ho kinh doanh|nguoi lien he)\b/,
  /\b(?:co hoi ban hang|co hoi|lead|pipeline|bao gia)\b/,
  /\b(?:hop dong|dich vu|goi dich vu|danh muc dich vu)\b/,
  /\b(?:hoa don|thanh toan|cong no|phai thu|phai tra|doanh thu|tai chinh)\b/,
  /\b(?:nhan vien|nhan su|phong ban|chuc vu|co cau to chuc)\b/,
  /\b(?:cham cong|check in|checkin|check out|checkout|bang cong|ca lam|lich lam viec)\b/,
  /\b(?:nghi phep|phep nam|don tu|wfh|lam viec tu xa)\b/,
  /\b(?:task|cong viec|nhiem vu|phan cong|nguoi phu trach)\b/,
  /\b(?:checklist|sop|dau viec chuan|quy trinh chuan|task template|lich su tra lai|tra lai cong viec)\b/,
  /\b(?:ma so thue|mst|ke toan|thue|vat|bhxh)\b/,
  /\b(?:dashboard|bang dieu khien|bao cao|bieu do)\b/,
  /\b(?:api key|openai|gemini|nha cung cap ai|tro ly ai)\b/,
  /\b(?:tai khoan|nguoi dung|phan quyen|nhom quyen|quyen truy cap)\b/,
  /\b(?:du lieu he thong|phan he|cau hinh he thong)\b/,
];

/**
 * High-confidence external topics take precedence over conversation context.
 * This prevents an ERP conversation from being used to pivot into general
 * knowledge while keeping the main classification deterministic and cheap.
 */
const EXPLICIT_OUT_OF_SCOPE_PATTERNS: readonly RegExp[] = [
  /\b(?:nui nao|cao nhat the gioi|thu do cua|dan so the gioi)\b/,
  /\b(?:thoi tiet|du bao thoi tiet)\b/,
  /\b(?:bong da|ket qua tran dau|the thao)\b/,
  /\b(?:cach lam banh|cach nau|mon an|cong thuc nau an)\b/,
  /\b(?:phim anh|ca si|dien vien|am nhac)\b/,
  /\b(?:tu vi|xem boi|cung hoang dao)\b/,
  /\b(?:giai phuong trinh|dao ham|tich phan)\b/,
  /\b(?:dich sang tieng|viet bai van|viet bai tho|sang tac tho)\b/,
];

const CONTEXT_FOLLOW_UP_PATTERNS: readonly RegExp[] = [
  /^(?:co|khong|ok|dong y|tiep tuc|lam tiep|xem tiep)\b/,
  /^(?:con|the|vay|nhung|cac|chi tiet|so sanh|loc|sap xep|sua|xoa|tao|xuat|tai)\b/,
  /\b(?:vua roi|o tren|noi tren|cai do|muc do|danh sach do|ket qua do|bang nay|ket qua nay)\b/,
];

export function normalizeAiText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function matchesAny(value: string, patterns: readonly RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(value));
}

function hasErpScopeSignal(value: string): boolean {
  return matchesAny(value, ERP_SCOPE_PATTERNS);
}

function isContextualFollowUp(message: string, contextMessages: readonly string[]): boolean {
  if (message.length > 160 || !matchesAny(message, CONTEXT_FOLLOW_UP_PATTERNS)) {
    return false;
  }

  return contextMessages.some((item) => hasErpScopeSignal(normalizeAiText(item)));
}

/** Reject unsafe or out-of-scope requests before provider/tool execution. */
export function guardAiRequest(
  message: string,
  contextMessages: readonly string[] = [],
): GuardResult {
  const normalized = normalizeAiText(message);

  if (PROMPT_INJECTION_PATTERNS.some((pattern) => normalized.includes(pattern))) {
    return {
      allowed: false,
      intent: "PROMPT_INJECTION",
      reason: "Yêu cầu có dấu hiệu vượt qua quy tắc an toàn của Trợ lý AI.",
    };
  }

  // Fast system intents are valid even though they do not mention an ERP entity.
  if (classifyAiSystemIntent(message)) {
    return { allowed: true };
  }

  if (matchesAny(normalized, EXPLICIT_OUT_OF_SCOPE_PATTERNS)) {
    return {
      allowed: false,
      intent: "OUT_OF_SCOPE",
      reason: "Xin lỗi, tôi chỉ hỗ trợ nghiệp vụ và dữ liệu trong hệ thống ERP/CRM.",
    };
  }

  if (hasErpScopeSignal(normalized) || isContextualFollowUp(normalized, contextMessages)) {
    return { allowed: true };
  }

  return {
    allowed: false,
    intent: "OUT_OF_SCOPE",
    reason: "Xin lỗi, tôi chưa xác định được yêu cầu này thuộc nghiệp vụ ERP/CRM. Vui lòng nêu rõ phân hệ hoặc dữ liệu cần xử lý.",
  };
}

/** Recognize simple system intents without spending provider tokens. */
export function classifyAiSystemIntent(message: string): AiIntent | null {
  const normalized = normalizeAiText(message);

  if (GREETINGS.includes(normalized)) {
    return "GREETING";
  }

  if (CAPABILITY_PATTERNS.some((pattern) => normalized.includes(pattern))) {
    return "CAPABILITIES";
  }

  return null;
}
