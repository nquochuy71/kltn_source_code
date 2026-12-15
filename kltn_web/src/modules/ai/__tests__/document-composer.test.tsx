import React, { isValidElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Handler-level component regression tests; not a substitute for browser QA.
const hooks = vi.hoisted(() => ({ cursor: 0, cells: [] as unknown[] }));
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
      return [hooks.cells[index], (next: unknown) => {
        hooks.cells[index] = typeof next === "function" ? next(hooks.cells[index]) : next;
      }];
    },
    useRef: (initial: unknown) => hooks.cells[slot({ current: initial })],
    useEffect: () => undefined,
    useId: () => "summary-title",
  };
});
vi.mock("@/components/common/ConfirmProvider", () => ({ useConfirm: () => vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/finance" }));
vi.mock("../chat-client", () => ({ requestAiChat: vi.fn(), listAiConversationHistory: vi.fn(async () => []),
  getAiConversationHistory: vi.fn(), deleteAiConversationHistory: vi.fn() }));
vi.mock("../components/AiProviderSelector", () => ({ AiProviderSelector: () => null,
  useAiProviderSelection: () => ({ providers: [{ provider: "OLLAMA" }], selectedProvider: "OLLAMA", selectProvider: vi.fn(), isLoadingProviders: false }) }));
vi.mock("../components/AiConversationSessionProvider", () => ({ useAiConversationSession: () => ({ session, state: session.getSnapshot() }) }));
import { requestAiChat } from "../chat-client";
import { AiConversationSession } from "../conversation-session";
import { AiAssistant } from "../components/AiAssistant";
import { AiFloatingAssistant } from "../components/AiFloatingAssistant";
import { AiDocumentBadge, AiDocumentPicker } from "../components/AiDocumentPicker";
import { AI_DOCUMENT_DEFAULT_MESSAGE } from "../document-schema";
import { AI_CHAT_MESSAGE_MAX_LENGTH } from "../schema";
import { AttachmentAiSummary } from "@/modules/chat/components/AttachmentAiSummary";

type Element = ReactElement<Record<string, unknown>>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elements(node.props.children)];
}
function render(component: () => ReactElement) {
  hooks.cursor = 0;
  return elements(component());
}
function find(nodes: Element[], predicate: (node: Element) => boolean) {
  const node = nodes.find(predicate);
  if (!node) throw new Error("Expected element was not rendered");
  return node;
}
const event = () => ({ preventDefault: vi.fn(), stopPropagation: vi.fn() });
type HandlerEvent = ReturnType<typeof event>;

let session: AiConversationSession;
beforeEach(() => { session = new AiConversationSession(); hooks.cells = []; hooks.cursor = 0; vi.clearAllMocks(); vi.stubGlobal("React", React); });
afterEach(() => { session.dispose(); vi.unstubAllGlobals(); });

describe("assistant greeting", () => {
  it.each([
    { userName: "  Nguyễn Văn An  ", expected: "Nguyễn Văn An" },
    { userName: undefined, expected: "bạn" },
    { userName: null, expected: "bạn" },
    { userName: "  ", expected: "bạn" },
  ])("renders the empty conversation with userName=$userName", ({ userName, expected }) => {
    const nodes = render(() => AiAssistant({ userName }));
    const heading = find(nodes, node => node.type === "h3");
    expect((heading.props.children as string[]).join("")).toBe(`Xin chào ${expected}, tôi có thể giúp gì cho bạn?`);
  });

  it("keeps an oversized prompt editable and blocks submission until it fits", async () => {
    const limit = AI_CHAT_MESSAGE_MAX_LENGTH;
    const longPrompt = "a".repeat(limit + 1);
    const draw = () => render(() => AiAssistant({ initialMessage: longPrompt }));
    await session.initialize();
    const nodes = draw();
    const input = find(nodes, node => node.type === "textarea");
    expect(input.props.value).toBe(longPrompt);
    expect(input.props.maxLength).toBeUndefined();
    expect(input.props["aria-invalid"]).toBe(true);
    expect(find(nodes, node => node.key === "send").props.disabled).toBe(true);
    (find(nodes, node => node.type === "form").props.onSubmit as (e: HandlerEvent) => void)(event());
    expect(requestAiChat).not.toHaveBeenCalled();

    (input.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: longPrompt.slice(0, limit) } });
    expect(find(draw(), node => node.key === "send").props.disabled).toBe(false);
  });
});

describe.each(["workspace", "floating"] as const)("%s file composer handlers", (variant) => {
  it("moves the file to the sent bubble immediately and Stop cannot submit another request", async () => {
    // Evaluate the top-level function, preserving its hook cells across renders.
    const draw = () => render(variant === "workspace" ? () => AiAssistant({}) : AiFloatingAssistant);
    let nodes = draw();
    if (variant === "floating") {
      (find(nodes, (node) => node.props["aria-label"] === "Mở Trợ lý AI").props.onClick as () => void)();
    }
    await session.initialize();
    nodes = draw();
    const file = new File(["Hợp đồng giả"], "contract.txt");
    (find(nodes, (node) => node.type === AiDocumentPicker).props.onChange as (file: File) => void)(file);
    nodes = draw();
    vi.mocked(requestAiChat).mockImplementationOnce(async (_message, _conversation, handlers) => {
      handlers?.onEvent?.({ type: "accepted", conversationId: "owned" });
      return new Promise((_resolve, reject) => handlers?.signal?.addEventListener("abort", () => reject(new Error("Stopped")), { once: true }));
    });
    const submit = find(nodes, (node) => node.type === "form").props.onSubmit as (event: HandlerEvent) => Promise<void> | void;
    const pending = submit(event());
    nodes = draw();
    expect(find(nodes, (node) => node.type === AiDocumentPicker).props.file).toBeNull();
    expect(find(nodes, (node) => node.type === AiDocumentBadge).props.document).toMatchObject({ name: file.name, size: file.size });
    expect(requestAiChat).toHaveBeenCalledTimes(1);
    expect(vi.mocked(requestAiChat).mock.calls[0][4]).toBe(file);
    expect(vi.mocked(requestAiChat).mock.calls[0][0]).toBe(AI_DOCUMENT_DEFAULT_MESSAGE);
    expect(vi.mocked(requestAiChat).mock.calls[0][2]?.uiContext).toEqual({ pathname: "/finance" });
    const stop = find(nodes, (node) => node.key === "stop");
    expect(stop.props.type).toBe("button");
    (stop.props.onClick as () => void)();
    await pending;
    await new Promise((resolve) => setTimeout(resolve, 0));
    nodes = draw();
    expect(find(nodes, (node) => node.key === "send").props.disabled).toBe(true);
    await (find(nodes, (node) => node.type === "form").props.onSubmit as typeof submit)(event());
    expect(requestAiChat).toHaveBeenCalledTimes(1);
    expect(find(nodes, (node) => node.type === AiDocumentBadge).props.document).toMatchObject({ name: file.name });
  });
});

it("renders internal-chat loading/result inline under the attachment, with cancellable retry", async () => {
  const attachment = { id: "file", originalName: "contract.pdf", size: 100, contentType: "application/pdf", url: "/file", downloadUrl: "/file" };
  let nodes = render(() => AttachmentAiSummary({ attachment, children: <a href="/file">contract.pdf</a> }));
  (find(nodes, (node) => node.type === "button").props.onClick as () => void)();
  nodes = render(() => AttachmentAiSummary({ attachment }));
  const panel = find(nodes, (node) => typeof node.type === "function");
  hooks.cells = []; // Separately exercise the child panel's hook state.
  const draw = () => render(() => (panel.type as (props: Record<string, unknown>) => ReactElement)(panel.props));
  nodes = draw();
  const fetchMock = vi.fn<typeof fetch>().mockImplementationOnce(async (_url, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("Stopped")), { once: true })));
  vi.stubGlobal("fetch", fetchMock);
  const pending = (find(nodes, (node) => node.key === "summarize").props.onClick as () => void)();
  nodes = draw();
  expect(nodes.some((node) => node.type === "dialog")).toBe(false);
  expect(find(nodes, (node) => node.props["aria-busy"] === true).type).toBe("div");
  (find(nodes, (node) => node.key === "stop").props.onClick as (event: HandlerEvent) => void)(event());
  await pending;
  await new Promise((resolve) => setTimeout(resolve, 0));
  nodes = draw();
  expect(find(nodes, (node) => node.props.role === "alert").props.children).toContain("Đã dừng đọc và tóm tắt tệp.");
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { answer: "Phí dịch vụ: 1 triệu đồng." } }), { headers: { "Content-Type": "application/json" } }));
  (find(nodes, (node) => node.key === "summarize").props.onClick as () => void)();
  await new Promise((resolve) => setTimeout(resolve, 0));
  nodes = draw();
  expect(nodes.some((node) => node.props.content === "Phí dịch vụ: 1 triệu đồng.")).toBe(true);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
