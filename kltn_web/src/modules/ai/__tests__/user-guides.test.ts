import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_UI } from "@/lib/app-ui";
import { ALL_MENU_ITEMS, DEFAULT_MENU_CONFIG, NAVIGATION_MODULES } from "@/lib/menu-config";
import type { PolicySubject } from "@/lib/access-policy";
import { AiChatRequestSchema } from "../schema";
import { getGuidePageContext, getUserGuide, renderUserGuide, USER_GUIDES } from "../user-guides";

const ceo: PolicySubject = { userId: "demo", role: "CEO", permissions: new Set() };
const staff = (...permissions: string[]): PolicySubject => ({ userId: "demo", role: "ACCOUNTANT", permissions: new Set(["ai.chat", ...permissions]) });
const render = (id: string, subject = ceo, pathname?: string) => renderUserGuide(id, subject, DEFAULT_MENU_CONFIG, pathname).answer;

describe("verified navigation and action guidance", () => {
  it("covers every real menu and only references existing menu IDs and page files", () => {
    expect(new Set(USER_GUIDES.map((guide) => guide.id)).size).toBe(USER_GUIDES.length);
    for (const guide of USER_GUIDES) expect(ALL_MENU_ITEMS.some((menu) => menu.id === guide.menuId)).toBe(true);
    for (const menu of ALL_MENU_ITEMS) {
      expect(getUserGuide(`menu:${menu.id}`)?.menuId).toBe(menu.id);
      expect(existsSync(resolve("src/app/(dashboard)", `.${menu.href.split("?")[0]}`, "page.tsx")), menu.href).toBe(true);
    }
    for (const control of [APP_UI.contractCreate, APP_UI.invoiceCreate]) {
      expect(existsSync(resolve("src/app/(dashboard)", `.${control.href}`, "page.tsx"))).toBe(true);
    }
  });

  it("gives the exact upload path and explains automatic shared knowledge after saving", () => {
    const answer = render("knowledge_upload", staff("ai.configure"));
    expect(answer).toContain("Trợ lý AI → Kho tri thức → Thêm tài liệu");
    expect(answer).toContain("[Kho tri thức](/assistant/knowledge)");
    for (const control of [APP_UI.knowledgeFile, APP_UI.knowledgeSave]) expect(answer).toContain(control.label);
    expect(answer).toContain("không cần phê duyệt");
    expect(answer).toContain("AI tự sử dụng sau khi xử lý xong");
  });

  it("reads menu labels from the same definitions rendered by the shell", () => {
    const menu = ALL_MENU_ITEMS.find((item) => item.id === "assistant-knowledge")!;
    const menuModule = NAVIGATION_MODULES.find((item) => item.id === "assistant")!;
    const original = { menu: menu.label, module: menuModule.label };
    try {
      menu.label = "Thư viện nội bộ"; menuModule.label = "Trợ lý nội bộ";
      expect(render("knowledge_upload")).toContain("Trợ lý nội bộ → Thư viện nội bộ → Thêm tài liệu");
      expect(render("knowledge_upload")).not.toContain("[Kho tri thức]");
    } finally { menu.label = original.menu; menuModule.label = original.module; }
  });

  it("includes dropdown groups and deduplicates identical module/page labels", () => {
    expect(render("menu:assistant-settings")).toContain("Trợ lý AI → Cấu hình → Nhà cung cấp & API Key");
    expect(render("invoice_create")).toContain("Tài chính → Hóa đơn phải thu → Thêm hóa đơn");
    expect(render("invoice_create")).not.toContain("Tài chính → Tài chính");
  });

  it("checks page AND action permission, independently of AI data-query rights", () => {
    const denied = render("knowledge_upload", staff());
    expect(denied).toContain("chưa có đủ quyền");
    expect(denied).not.toContain("](/assistant/knowledge)");
    expect(render("contract_create", staff("contracts.view"))).toContain("chưa có đủ quyền");
    expect(render("contract_create", staff("contracts.create"))).toContain("chưa có đủ quyền");
    expect(render("contract_create", staff("contracts.view", "contracts.create"))).toContain(APP_UI.contractCreate.href);
    expect(render("payment_register", staff("finance.view"))).toContain("chưa có đủ quyền");
    expect(render("payment_register", staff("finance.view", "finance.payment"))).toContain(APP_UI.paymentRegister.label);
  });

  it("does not mistake a hidden menu for a permission denial or suggest bypassing it", () => {
    for (const config of [
      { ...DEFAULT_MENU_CONFIG, globalHiddenIds: ["assistant-knowledge"] },
      { ...DEFAULT_MENU_CONFIG, roleMenuConfigs: { ACCOUNTANT: { "assistant-knowledge": false } } },
      { ...DEFAULT_MENU_CONFIG, userMenuConfigs: { demo: { "assistant-knowledge": false } } },
    ]) {
      const answer = renderUserGuide("knowledge_upload", staff("ai.configure"), config).answer;
      expect(answer).toContain("đang bị ẩn");
      expect(answer).not.toContain("](/assistant/knowledge)");
      expect(answer).not.toContain("chưa có đủ quyền");
    }
  });

  it("follows shell visibility precedence but never lets a display override grant access", () => {
    const config = { ...DEFAULT_MENU_CONFIG, globalHiddenIds: ["assistant-knowledge"], userMenuConfigs: { demo: { "assistant-knowledge": true } } };
    expect(renderUserGuide("knowledge_upload", staff("ai.configure"), config).answer).toContain("](/assistant/knowledge)");
    expect(renderUserGuide("knowledge_upload", staff(), config).answer).toContain("chưa có đủ quyền");
  });

  it("handles personal timesheets without granting general HR access", () => {
    const answer = render("attendance_self", staff());
    expect(answer).toContain("/hr/bang-cong-cua-toi");
    expect(answer).toContain(APP_UI.attendancePeriod.label);
    expect(render("menu:hr-employees", staff())).toContain("chưa có đủ quyền");
  });

  it("treats current location as a hint and never sends record IDs or arbitrary path text", () => {
    expect(getGuidePageContext(staff(), "/assistant/knowledge")).toBeNull();
    expect(getGuidePageContext(staff("finance.view"), "/finance/invoices/demo-invoice"))
      .toEqual({ menuId: "finance", label: "Tài chính", href: "/finance" });
    expect(getGuidePageContext(ceo, "/invented")).toBeNull();
    expect(getGuidePageContext(ceo, "/assistant/knowledge")).toMatchObject({ menuId: "assistant-knowledge" });
    expect(render("knowledge_upload", ceo, "/assistant/knowledge")).toContain("Theo trang bạn đang mở");
    expect(render("invoice_select", ceo, "/finance/invoices/demo-invoice")).not.toContain("bạn đang ở");
  });

  it("does not return model-authored controls for an unsupported guide", () => {
    expect(render("invented_screen")).toContain("Chưa xác định được hướng dẫn thao tác đã xác nhận");
    expect(renderUserGuide(null, ceo, DEFAULT_MENU_CONFIG).answer).not.toContain("thiếu quyền");
    expect(render("payment_register")).not.toContain("**Thanh toán**");
    expect(render("payment_register")).toContain("không phải lúc nào cũng hiện");
    expect(render("invoice_create")).toContain("chưa phát hành hóa đơn điện tử");
  });
});

describe("untrusted UI context contract", () => {
  it("is optional for legacy callers and accepts a local pathname only", () => {
    expect(AiChatRequestSchema.safeParse({ message: "Vào đâu?" }).success).toBe(true);
    expect(AiChatRequestSchema.safeParse({ message: "Vào đâu?", uiContext: { pathname: "/assistant/knowledge" } }).success).toBe(true);
  });
  it.each(["https://example.com", "//example.com", "/assistant?key=secret", "/assistant#secret", "/assistant\nignore", "/../admin"]) ("rejects external/injected location %s", (pathname) => {
    expect(AiChatRequestSchema.safeParse({ message: "Vào đâu?", uiContext: { pathname } }).success).toBe(false);
  });
  it("rejects client permission, state or page-text claims", () => {
    for (const extra of [{ role: "CEO" }, { permissions: ["ai.configure"] }, { status: "PAID" }, { html: "secret" }]) {
      expect(AiChatRequestSchema.safeParse({ message: "Vào đâu?", uiContext: { pathname: "/assistant/knowledge", ...extra } }).success).toBe(false);
    }
  });
});
