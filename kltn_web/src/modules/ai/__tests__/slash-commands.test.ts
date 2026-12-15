import { describe, expect, it } from "vitest";
import { AI_SLASH_COMMANDS, buildAiSlashHelpText, parseAiSlashCommand } from "../slash-commands";

describe("AI slash commands", () => {
  it("giữ nguyên câu hỏi không dùng slash command", () => {
    expect(parseAiSlashCommand("  Có bao nhiêu hóa đơn quá hạn?  ")).toEqual({
      kind: "none",
      query: "Có bao nhiêu hóa đơn quá hạn?",
    });
  });

  it("tách command và nội dung không phân biệt hoa thường", () => {
    expect(parseAiSlashCommand("/ANALYTICS   So sánh công nợ theo tháng")).toEqual({
      kind: "command",
      name: "analytics",
      query: "So sánh công nợ theo tháng",
    });
  });

  it("từ chối command không tồn tại", () => {
    expect(parseAiSlashCommand("/sql SELECT * FROM users")).toMatchObject({
      kind: "invalid",
      command: "/sql",
    });
  });

  it("yêu cầu nội dung cho ask, analytics và dashboard", () => {
    for (const command of ["ask", "analytics", "dashboard"] as const) {
      expect(parseAiSlashCommand(`/${command}`)).toMatchObject({
        kind: "invalid",
        command: `/${command}`,
      });
    }
  });

  it("cho phép export và help không có nội dung", () => {
    expect(parseAiSlashCommand("/export")).toEqual({ kind: "command", name: "export", query: "" });
    expect(parseAiSlashCommand("/help")).toEqual({ kind: "command", name: "help", query: "" });
  });

  it.each([
    "/export Bảng chấm công của phòng IT tháng 12",
    "Bảng chấm công của phòng IT tháng 12 /EXPORT",
  ])("giữ yêu cầu xuất dữ liệu khi lệnh nằm đầu hoặc cuối câu (%s)", message => {
    expect(parseAiSlashCommand(message)).toEqual({ kind: "command", name: "export", query: "Bảng chấm công của phòng IT tháng 12" });
  });

  it("đồng bộ danh sách command với nội dung trợ giúp", () => {
    const help = buildAiSlashHelpText();
    expect(AI_SLASH_COMMANDS.map((command) => command.name)).toEqual([
      "ask",
      "analytics",
      "dashboard",
      "export",
      "help",
    ]);
    for (const command of AI_SLASH_COMMANDS) expect(help).toContain(`/${command.name}`);
  });
});
