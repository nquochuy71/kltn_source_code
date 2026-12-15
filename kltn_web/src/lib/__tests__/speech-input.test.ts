import { afterEach, describe, expect, it, vi } from "vitest";
import { cancelSpeechInput, SpeechInputSession, speechAvailability, type BrowserSpeechRecognition } from "../speech-input";

function fixture(value = "", selection = [value.length, value.length], maxLength = 2_000) {
  const input = { value, selectionStart: selection[0], selectionEnd: selection[1], maxLength };
  const recognition: BrowserSpeechRecognition = {
    lang: "", continuous: false, interimResults: false,
    onstart: null, onend: null, onresult: null, onerror: null,
    start: vi.fn(), stop: vi.fn(), abort: vi.fn(),
  };
  const onText = vi.fn((text: string) => { input.value = text; });
  const onError = vi.fn();
  const create = vi.fn(() => recognition);
  const session = new SpeechInputSession({ input: () => input, onText, onError, create });
  const result = (...parts: string[]) => recognition.onresult?.({ results: parts.map(transcript => [{ transcript }]) });
  return { input, recognition, onText, onError, create, session, result };
}

afterEach(() => { cancelSpeechInput(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("speech input availability", () => {
  it("is safe during server rendering and on unsupported browsers", () => {
    expect(speechAvailability()).toBe("unsupported");
    vi.stubGlobal("window", { isSecureContext: true });
    expect(speechAvailability()).toBe("unsupported");
  });
  it.each(["SpeechRecognition", "webkitSpeechRecognition"])("supports %s without allowing insecure HTTP", key => {
    vi.stubGlobal("window", { [key]: class {}, isSecureContext: false });
    expect(speechAvailability()).toBe("insecure");
    vi.stubGlobal("window", { [key]: class {}, isSecureContext: true });
    expect(speechAvailability()).toBe("available");
  });
});

describe("speech input sessions", () => {
  it("only requests the microphone on an explicit start and uses Vietnamese", () => {
    const f = fixture();
    expect(f.create).not.toHaveBeenCalled();
    expect(f.session.getSnapshot()).toBe("idle");
    f.session.start(); f.session.start();
    expect(f.recognition.start).toHaveBeenCalledTimes(1);
    expect(f.recognition.lang).toBe("vi-VN");
    expect(f.recognition.interimResults).toBe(true);
    f.recognition.onstart?.();
    expect(f.session.getSnapshot()).toBe("listening");
    expect(f.onText).not.toHaveBeenCalled();
  });

  it("replaces provisional words without repeating earlier sentences", () => {
    const f = fixture("Xin hỏi:"); f.session.start();
    f.result("khách"); expect(f.input.value).toBe("Xin hỏi: khách");
    f.result("khách hàng"); expect(f.input.value).toBe("Xin hỏi: khách hàng");
    f.result("khách hàng", "nào quá hạn?");
    expect(f.input.value).toBe("Xin hỏi: khách hàng nào quá hạn?");
    f.result("khách hàng", "nào quá hạn?");
    expect(f.input.value).toBe("Xin hỏi: khách hàng nào quá hạn?");
  });

  it("inserts at the caret and preserves text after it", () => {
    const f = fixture("Xin hỏi hôm nay", [7, 7]); f.session.start(); f.result("công nợ");
    expect(f.input.value).toBe("Xin hỏi công nợ hôm nay");
  });

  it("replaces a selected passage while preserving punctuation", () => {
    const f = fixture("Xem cũ?", [4, 6]); f.session.start(); f.result("công nợ");
    expect(f.input.value).toBe("Xem công nợ?");
  });

  it("does not add redundant whitespace around a new line", () => {
    const f = fixture("Xin hỏi:\n"); f.session.start(); f.result("ai đang nghỉ?");
    expect(f.input.value).toBe("Xin hỏi:\nai đang nghỉ?");
  });

  it("never overwrites a draft edited by typing or selecting an emoji", () => {
    const f = fixture(); f.session.start(); f.result("khách hàng");
    f.input.value = "Tôi đã sửa ✨"; f.result("khách hàng nợ quá hạn");
    expect(f.input.value).toBe("Tôi đã sửa ✨");
    expect(f.recognition.abort).toHaveBeenCalledTimes(1);
  });

  it("cancels programmatic resets and ignores late callbacks after send or navigation", () => {
    const f = fixture(); f.session.start(); f.result("bản nháp");
    const lateResult = f.recognition.onresult;
    f.input.value = ""; f.session.reconcile();
    lateResult?.({ results: [[{ transcript: "không được ghi vào hội thoại mới" }]] });
    expect(f.input.value).toBe("");
    expect(f.session.getSnapshot()).toBe("idle");
  });

  it("accepts final words on Stop, then releases the session without sending", () => {
    const f = fixture(); f.session.start(); f.recognition.onstart?.();
    f.result("xem công"); f.session.stop();
    expect(f.recognition.stop).toHaveBeenCalledTimes(1);
    expect(f.session.getSnapshot()).toBe("stopping");
    f.result("xem công nợ"); f.recognition.onend?.();
    expect(f.input.value).toBe("xem công nợ");
    expect(f.session.getSnapshot()).toBe("idle");
    expect(f.onError).not.toHaveBeenCalled();
  });

  it("can cancel a pending permission request and ignore its delayed start", () => {
    const f = fixture(); f.session.start();
    const lateStart = f.recognition.onstart;
    f.session.stop(); lateStart?.();
    expect(f.recognition.abort).toHaveBeenCalledTimes(1);
    expect(f.session.getSnapshot()).toBe("idle");
  });

  it("recovers if the browser does not end a stopped session", () => {
    vi.useFakeTimers();
    const f = fixture(); f.session.start(); f.recognition.onstart?.(); f.session.stop();
    vi.advanceTimersByTime(3_000);
    expect(f.session.getSnapshot()).toBe("idle");
    expect(f.recognition.abort).toHaveBeenCalledTimes(1);
    f.session.start(); expect(f.recognition.start).toHaveBeenCalledTimes(2);
  });

  it("releases the first composer when another one starts listening", () => {
    const first = fixture(); const second = fixture();
    first.session.start(); first.result("giữ chữ này"); second.session.start();
    expect(first.recognition.abort).toHaveBeenCalledTimes(1);
    expect(first.input.value).toBe("giữ chữ này");
    expect(second.session.getSnapshot()).toBe("starting");
    cancelSpeechInput(); expect(second.recognition.abort).toHaveBeenCalledTimes(1);
  });

  it("enforces the message limit without discarding the suffix", () => {
    const f = fixture("X?", [1, 1], 10); f.session.start(); f.result("rất nhiều nội dung");
    expect(f.input.value).toBe("X rất nhi?");
    expect(f.input.value.length).toBe(10);
    expect(f.session.getSnapshot()).toBe("idle");
    expect(f.onError).toHaveBeenCalledWith(expect.stringContaining("giới hạn 10"));
  });

  it("does not open a microphone for a full input, but allows replacing a selection", () => {
    const f = fixture("12345", [5, 5], 5); f.session.start();
    expect(f.recognition.start).not.toHaveBeenCalled();
    f.input.selectionStart = 0; f.input.selectionEnd = 5; f.session.start(); f.result("mới");
    expect(f.input.value).toBe("mới");
  });

  it.each([
    ["not-allowed", "quyền micro"], ["service-not-allowed", "dịch vụ"],
    ["audio-capture", "micro"], ["network", "Internet"],
    ["no-speech", "Chưa nghe"], ["language-not-supported", "tiếng Việt"],
  ])("keeps typed text and explains %s errors", (error, explanation) => {
    const f = fixture("bản nháp"); f.session.start(); f.recognition.onerror?.({ error });
    expect(f.input.value).toBe("bản nháp");
    expect(f.onError).toHaveBeenCalledWith(expect.stringContaining(explanation));
    expect(f.session.getSnapshot()).toBe("idle");
  });

  it("ends quietly on a user cancellation and recovers from synchronous start failures", () => {
    const f = fixture(); f.session.start(); f.recognition.onerror?.({ error: "aborted" });
    expect(f.onError).not.toHaveBeenCalled();
    vi.mocked(f.recognition.start).mockImplementation(() => { throw new Error("service unavailable"); });
    f.session.start(); expect(f.onError).toHaveBeenCalledTimes(1);
    expect(f.session.getSnapshot()).toBe("idle");
  });
});
