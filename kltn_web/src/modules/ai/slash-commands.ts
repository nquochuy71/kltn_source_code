export const AI_SLASH_COMMANDS = [
  {
    name: "ask",
    label: "Tra cứu",
    description: "Tra cứu dữ liệu hoặc hướng dẫn nghiệp vụ trong phạm vi được cấp quyền.",
    usage: "/ask <câu hỏi>",
    example: "/ask Công ty Minh An đang sử dụng dịch vụ nào?",
    requiresQuery: true,
  },
  {
    name: "analytics",
    label: "Phân tích",
    description: "Phân tích, so sánh hoặc tổng hợp số liệu ERP bằng truy vấn chỉ đọc.",
    usage: "/analytics <yêu cầu phân tích>",
    example: "/analytics So sánh công nợ quá hạn theo loại khách hàng",
    requiresQuery: true,
  },
  {
    name: "dashboard",
    label: "Dashboard",
    description: "Tạo hoặc chỉnh sửa dashboard theo schema và quyền hiện có.",
    usage: "/dashboard <yêu cầu dashboard>",
    example: "/dashboard Tạo bảng điều hành công nợ theo trạng thái",
    requiresQuery: true,
  },
  {
    name: "export",
    label: "Xuất tệp",
    description: "Dùng /export riêng để xuất kết quả hội thoại gần nhất. Mặc định Excel.",
    usage: "/export [yêu cầu hoặc xlsx|pdf|docx]",
    example: "/export Xuất bảng chấm công phòng Kế toán tháng này ra Excel",
    requiresQuery: false,
  },
  {
    name: "help",
    label: "Trợ giúp",
    description: "Hiển thị danh sách slash command và cách sử dụng.",
    usage: "/help",
    example: "/help",
    requiresQuery: false,
  },
] as const;

export type AiSlashCommandName = (typeof AI_SLASH_COMMANDS)[number]["name"];

export type AiSlashCommandResult =
  | { kind: "none"; query: string }
  | { kind: "command"; name: AiSlashCommandName; query: string }
  | { kind: "invalid"; command: string; message: string };

const COMMANDS_BY_NAME = new Map<string, (typeof AI_SLASH_COMMANDS)[number]>(
  AI_SLASH_COMMANDS.map((command) => [command.name, command]),
);

export function parseAiSlashCommand(input: string): AiSlashCommandResult {
  const trimmed = input.trim();
  if (!trimmed.startsWith("/")) {
    const exportSuffix = /\s+\/export(?:\s+((?:excel|xlsx|pdf|word|docx)(?:[\s,]+(?:excel|xlsx|pdf|word|docx))*))?$/iu.exec(trimmed);
    if (!exportSuffix) return { kind: "none", query: trimmed };
    const body = trimmed.slice(0, exportSuffix.index).trim();
    return { kind: "command", name: "export", query: exportSuffix[1] ? `${body} ${exportSuffix[1]}` : body };
  }

  const match = /^\/([^\s]+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  if (!match) {
    return {
      kind: "invalid",
      command: trimmed,
      message: "Lệnh không hợp lệ. Nhập /help để xem danh sách lệnh.",
    };
  }

  const commandName = match[1].toLowerCase();
  const command = COMMANDS_BY_NAME.get(commandName);
  if (!command) {
    return {
      kind: "invalid",
      command: `/${commandName}`,
      message: `Không hỗ trợ lệnh /${commandName}. Nhập /help để xem danh sách lệnh.`,
    };
  }

  const query = (match[2] ?? "").trim();
  if (command.requiresQuery && !query) {
    return {
      kind: "invalid",
      command: `/${command.name}`,
      message: `Lệnh /${command.name} cần có nội dung. Cách dùng: ${command.usage}.`,
    };
  }

  return { kind: "command", name: command.name, query };
}

export function buildAiSlashHelpText(): string {
  return [
    "Các lệnh đang hỗ trợ:",
    "",
    ...AI_SLASH_COMMANDS
      .filter((command) => command.name !== "help")
      .map((command) => `- \`${command.usage}\`: ${command.description}`),
    "- `/help`: Hiển thị hướng dẫn này.",
    "",
    "Bạn vẫn có thể nhập câu hỏi bình thường mà không cần slash command.",
  ].join("\n");
}

