import { describe, expect, it } from "vitest";
import { buildDirectConversationKey } from "../constants";
import {
  CHAT_MESSAGE_MAX_LENGTH,
  ChatEmployeeSearchSchema,
  ChatMessagePageSchema,
  SendChatMessageWithAttachmentsSchema,
  SendChatMessageSchema,
} from "../validation";

describe("chat validation", () => {
  it("chỉ tìm nhân viên khi có ít nhất 2 ký tự", () => {
    expect(ChatEmployeeSearchSchema.safeParse({ q: "a" }).success).toBe(false);
    expect(ChatEmployeeSearchSchema.safeParse({ q: " An " }).data).toEqual({ q: "An" });
  });

  it("chuẩn hóa nội dung và từ chối tin nhắn trống hoặc quá dài", () => {
    expect(SendChatMessageSchema.parse({ content: "  Xin chào  " }).content).toBe("Xin chào");
    expect(SendChatMessageSchema.safeParse({ content: "   " }).success).toBe(false);
    expect(
      SendChatMessageSchema.safeParse({ content: "a".repeat(CHAT_MESSAGE_MAX_LENGTH + 1) }).success,
    ).toBe(false);
  });

  it("cho phép gửi chỉ tệp và chặn định dạng không hỗ trợ", () => {
    expect(SendChatMessageWithAttachmentsSchema.safeParse({
      content: "",
      files: [{ name: "bao-cao.xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", size: 1024 }],
    }).success).toBe(true);
    expect(SendChatMessageWithAttachmentsSchema.safeParse({
      content: "",
      files: [{ name: "chuong-trinh.exe", type: "application/octet-stream", size: 1024 }],
    }).success).toBe(false);
    expect(SendChatMessageWithAttachmentsSchema.safeParse({ content: "", files: [] }).success).toBe(false);
  });

  it("giới hạn kích thước trang tin nhắn", () => {
    expect(ChatMessagePageSchema.parse({}).limit).toBe(20);
    expect(ChatMessagePageSchema.safeParse({ limit: 51 }).success).toBe(false);
  });
});

describe("direct conversation key", () => {
  it("tạo cùng một khóa bất kể ai mở hội thoại trước", () => {
    expect(buildDirectConversationKey("user-b", "user-a")).toBe("user-a:user-b");
    expect(buildDirectConversationKey("user-a", "user-b")).toBe("user-a:user-b");
  });
});
