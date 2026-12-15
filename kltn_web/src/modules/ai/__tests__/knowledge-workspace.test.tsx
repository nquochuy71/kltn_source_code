import React, { isValidElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_MENU_ITEMS, resolveVisibleMenuModules } from "@/lib/menu-config";

// Handler-level regressions; browser accessibility/layout still require manual QA.
const hooks = vi.hoisted(() => ({ cursor: 0, cells: [] as unknown[], effects: [] as (() => unknown)[] }));
const confirm = vi.hoisted(() => vi.fn(async () => true));
vi.mock("react", async (original) => {
  const actual = await original<typeof import("react")>();
  function slot(initial: unknown) {
    const index = hooks.cursor++;
    if (!(index in hooks.cells)) hooks.cells[index] = typeof initial === "function" ? initial() : initial;
    return index;
  }
  return { ...actual,
    useState: (initial: unknown) => {
      const index = slot(initial);
      return [hooks.cells[index], (next: unknown) => { hooks.cells[index] = typeof next === "function" ? next(hooks.cells[index]) : next; }];
    },
    useRef: (initial: unknown) => hooks.cells[slot({ current: initial })],
    useEffect: (effect: () => unknown) => { hooks.effects.push(effect); },
    useCallback: (callback: unknown) => callback,
  };
});
vi.mock("@/components/common/ConfirmProvider", () => ({ useConfirm: () => confirm }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { KnowledgeWorkspace } from "../components/KnowledgeWorkspace";

type Element = ReactElement<Record<string, unknown>>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elements(node.props.children)];
}
function draw() { hooks.cursor = 0; hooks.effects = []; return elements(KnowledgeWorkspace()); }
function find(nodes: Element[], predicate: (node: Element) => boolean) {
  const node = nodes.find(predicate);
  if (!node) throw new Error("Expected element was not rendered");
  return node;
}
function text(node: unknown): string {
  if (Array.isArray(node)) return node.map(text).join("");
  if (isValidElement<Record<string, unknown>>(node)) return text(node.props.children);
  return typeof node === "string" || typeof node === "number" ? String(node) : "";
}
function button(nodes: Element[], label: string) { return find(nodes, (node) => node.type === "button" && text(node) === label); }
function click(node: Element) { (node.props.onClick as () => unknown)(); }
function change(nodes: Element[], id: string, value: string) {
  (find(nodes, (node) => node.props.id === id).props.onChange as (event: { target: { value: string } }) => void)({ target: { value } });
}
async function flush() { for (let index = 0; index < 20; index++) await Promise.resolve(); }
const document = { id: "doc-one", title: "Quy trình hóa đơn", category: "INTERNAL_SOP", status: "DRAFT", version: 1,
  sourceFileName: "guide.txt", sourceFileSize: 120, sourceUrl: null, description: null,
  contentText: "Kiểm tra thông tin khách hàng trước khi lập hóa đơn.", extractionWarnings: [],
  createdAt: "2026-10-14T00:00:00.000Z", updatedAt: "2026-10-14T00:00:00.000Z", indexedAt: null,
  createdById: "curator", reviewedById: null, accessDomain: null, requiredPermission: null, allowedRoles: [],
  chunkCount: 0, effectiveFrom: null, effectiveTo: null, supersedesId: null };
function success(data: unknown) { return Promise.resolve({ ok: true, json: async () => ({ success: true, data }) }); }

beforeEach(() => {
  hooks.cells = []; hooks.cursor = 0; hooks.effects = [];
  vi.clearAllMocks(); confirm.mockResolvedValue(true); vi.stubGlobal("React", React);
});
afterEach(() => vi.unstubAllGlobals());

describe("Knowledge workspace navigation", () => {
  it("places the curator tab immediately before configuration and checks ai.configure", () => {
    const items = ALL_MENU_ITEMS.filter((item) => item.moduleId === "assistant");
    const index = items.findIndex((item) => item.id === "assistant-knowledge");
    expect(items[index].iconName).toBe("BookOpen");
    expect(items[index].requiredPermission).toBe("ai.configure");
    expect(items[index + 1].navigationGroupId).toBe("assistant-configuration");
    expect(resolveVisibleMenuModules({ id: "employee", role: "ACCOUNTANT", permissions: ["ai.chat"] })
      .flatMap((module) => module.items).some((item) => item.id === "assistant-knowledge")).toBe(false);
  });
});

describe("Knowledge document editing handlers", () => {
  it("selects visible documents, cancels deletion, then deletes only the confirmed selection", async () => {
    const other = { ...document, id: "doc-two", title: "Hướng dẫn kê khai" };
    let documents = [document, other];
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      if (init?.method !== "DELETE") return success({ documents, canManage: true });
      documents = [other];
      return success({ deletedIds: [document.id], pendingIds: [] });
    });
    vi.stubGlobal("fetch", fetchMock);
    draw(); hooks.effects[0](); await flush();

    const check = (label: string, checked: boolean) => {
      const checkbox = find(draw(), (element) => element.props["aria-label"] === label);
      (checkbox.props.onChange as (event: { target: { checked: boolean } }) => void)({ target: { checked } });
    };
    check("Chọn tất cả tài liệu đang hiển thị", true);
    confirm.mockResolvedValueOnce(false);
    click(button(draw(), "Xóa đã chọn (2)")); await flush();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);

    check(`Chọn tài liệu ${other.title}, phiên bản 1`, false);
    click(button(draw(), "Xóa đã chọn (1)")); await flush();
    expect(confirm).toHaveBeenLastCalledWith(expect.objectContaining({ variant: "danger" }));
    expect(fetchMock.mock.calls.find(([, init]) => init?.method === "DELETE")?.[1]?.body).toBe(JSON.stringify({ ids: [document.id] }));
    expect(text(draw())).not.toContain(document.title);
    expect(button(draw(), other.title)).toBeDefined();
  });

  it("shows background PDF progress and does not offer publication while pages are queued", async () => {
    const queued = { ...document, contentText: "", sourceFileName: "long.pdf",
      ingestion: { id: "job", status: "QUEUED", totalPages: null, pages: [], updatedAt: document.updatedAt, indexCursor: 0, errorMessage: null } };
    vi.stubGlobal("fetch", vi.fn((url: string) => url.includes(`/${document.id}`)
      ? success({ document: queued, similarDocuments: [] }) : success({ documents: [queued], canManage: true, hasMore: false })));
    draw(); hooks.effects[0](); await flush();
    click(button(draw(), document.title)); await flush();
    const nodes = draw();
    expect(find(nodes, (node) => node.type === "textarea").props.disabled).toBe(true);
    expect(nodes.some((node) => node.type === "button" && text(node) === "Duyệt & xuất bản")).toBe(false);
    expect(text(nodes)).toContain("Đang xử lý nền");
    expect(nodes.some((node) => node.props.documentId === document.id && node.props.initial === queued.ingestion)).toBe(true);
  });
  it("renders required errors inline without sending an empty request", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    click(button(draw(), "Thêm tài liệu"));
    const nodes = draw();
    (find(nodes, (node) => node.type === "form").props.onSubmit as (event: { preventDefault: () => void }) => void)({ preventDefault: vi.fn() });
    await flush();
    const failed = draw();
    expect(find(failed, (node) => node.props.id === "knowledge-title").props["aria-invalid"]).toBe(true);
    expect(find(failed, (node) => node.props.name === "title").props.error).toBe("Nhập tên tài liệu.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("saves the attachment in one request without a separate publication action", async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === "POST") return success({ documentId: document.id });
      if (url.includes(`/${document.id}`)) return success({ document: { ...document, status: "PUBLISHED" }, similarDocuments: [] });
      return success({ documents: [document], canManage: true, hasMore: false });
    });
    vi.stubGlobal("fetch", fetchMock);
    click(button(draw(), "Thêm tài liệu"));
    let nodes = draw(); change(nodes, "knowledge-title", document.title);
    const file = new File([document.contentText], "guide.txt", { type: "text/plain" });
    (find(nodes, (node) => node.props.id === "knowledge-file").props.onChange as (event: { target: { files: File[] } }) => void)({ target: { files: [file] } });
    nodes = draw();
    expect(find(nodes, (node) => node.type === "textarea").props.disabled).toBe(true);
    (find(nodes, (node) => node.type === "form").props.onSubmit as (event: { preventDefault: () => void }) => void)({ preventDefault: vi.fn() });
    await flush();
    nodes = draw();
    expect(find(nodes, (node) => node.type === "textarea").props.value).toBe(document.contentText);
    expect(nodes.some((node) => node.type === "button" && text(node).includes("Duyệt"))).toBe(false);
    expect(nodes.some((node) => node.props.id === "knowledge-embeddingProvider")).toBe(false);
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect((post[1]?.body as FormData).get("file")).toBe(file);
    expect([...(post[1]?.body as FormData).keys()].sort()).toEqual(["file", "title"]);
    expect(fetchMock.mock.calls.some(([url]) => url.endsWith("/publish"))).toBe(false);
  });

  it("Stop aborts the upload without submitting a second document", async () => {
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("Stopped")), { once: true });
    }));
    vi.stubGlobal("fetch", fetchMock);
    click(button(draw(), "Thêm tài liệu"));
    let nodes = draw(); change(nodes, "knowledge-title", "Hướng dẫn kiểm thử");
    change(draw(), "knowledge-contentText", "Nội dung quy trình kiểm thử.");
    nodes = draw();
    const submit = find(nodes, (node) => node.type === "form").props.onSubmit as (event: { preventDefault: () => void }) => void;
    submit({ preventDefault: vi.fn() }); nodes = draw();
    const stop = find(nodes, (node) => node.key === "stop");
    expect(stop.props.type).toBe("button");
    const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    (stop.props.onClick as (input: typeof event) => void)(event);
    await flush();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(text(draw())).toContain("Đã dừng xử lý");
  });

  it("only offers title, description, file, searchable content and Save when adding a document", () => {
    click(button(draw(), "Thêm tài liệu"));
    const nodes = draw();
    expect(nodes.filter((node) => typeof node.props.id === "string" && node.props.id.startsWith("knowledge-"))
      .map((node) => node.props.id)).toEqual(["knowledge-title", "knowledge-description", "knowledge-file", "knowledge-contentText"]);
    expect(button(nodes, "Lưu").props.type).toBe("submit");
    expect(text(nodes)).not.toContain("Quyền đọc và hiệu lực");
    expect(text(nodes)).not.toContain("Nhóm tài liệu");
  });

  it("keeps published content read-only and preserves legacy source citations in a new version", async () => {
    const published = { ...document, status: "PUBLISHED", sourceUrl: "Luật kế toán, Điều 67", chunkCount: 2 };
    vi.stubGlobal("fetch", vi.fn((url: string) => url.includes(`/${document.id}`)
      ? success({ document: published, similarDocuments: [] }) : success({ documents: [published], canManage: true, hasMore: false })));
    draw(); hooks.effects[0](); await flush();
    click(button(draw(), document.title)); await flush();
    expect(find(draw(), (node) => node.type === "textarea").props.disabled).toBe(true);
    click(button(draw(), "Tạo phiên bản mới"));
    const nodes = draw();
    expect(find(nodes, (node) => node.type === "textarea").props.disabled).toBe(false);
    expect(nodes.some((node) => node.props.id === "knowledge-sourceUrl")).toBe(false);
    expect(find(nodes, (node) => node.props.id === "knowledge-description").props.value).toContain("Luật kế toán, Điều 67");
    expect(nodes.some((node) => node.props.id === "knowledge-accessDomain" || node.props.id === "knowledge-requiredPermission")).toBe(false);
    expect(text(nodes)).toContain("Đang tạo phiên bản mới");
  });

  it("requests older documents using the server offset instead of hiding documents after the first page", async () => {
    const older = { ...document, id: "older", title: "Tài liệu cũ" };
    const fetchMock = vi.fn((url: string) => url.includes("offset=1")
      ? success({ documents: [older], canManage: true, hasMore: false })
      : success({ documents: [document], canManage: true, hasMore: true }));
    vi.stubGlobal("fetch", fetchMock);
    draw(); hooks.effects[0](); await flush();
    click(button(draw(), "Tải thêm tài liệu")); await flush();
    expect(fetchMock.mock.calls[1][0]).toContain("offset=1");
    expect(fetchMock.mock.calls[1][0]).not.toContain("status=");
    const nodes = draw();
    expect(button(nodes, document.title)).toBeDefined();
    expect(button(nodes, older.title)).toBeDefined();
  });
});
