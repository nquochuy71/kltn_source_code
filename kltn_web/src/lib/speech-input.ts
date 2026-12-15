// The Web Speech API is not included in TypeScript's DOM types in all browsers.
export type SpeechResults = ArrayLike<ArrayLike<{ transcript: string }>>;
export interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: { results: SpeechResults }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type SpeechConstructor = new () => BrowserSpeechRecognition;
type SpeechWindow = Window & { SpeechRecognition?: SpeechConstructor; webkitSpeechRecognition?: SpeechConstructor };
export type SpeechPhase = "idle" | "starting" | "listening" | "stopping";
type InputTarget = Pick<HTMLTextAreaElement, "value" | "selectionStart" | "selectionEnd" | "maxLength">;

function recognitionConstructor() {
  if (typeof window === "undefined") return undefined;
  const browser = window as SpeechWindow;
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

export function speechAvailability(): "available" | "insecure" | "unsupported" {
  if (typeof window === "undefined" || !recognitionConstructor()) return "unsupported";
  return window.isSecureContext ? "available" : "insecure";
}

export function speechErrorMessage(error: string) {
  switch (error) {
    case "not-allowed": case "service-not-allowed":
      return "Chưa được phép nhận giọng nói. Kiểm tra quyền micro và dịch vụ nhận dạng trong trình duyệt.";
    case "audio-capture": return "Không truy cập được micro. Kiểm tra micro và quyền sử dụng của trình duyệt.";
    case "no-speech": return "Chưa nghe được giọng nói. Bấm micro để thử lại.";
    case "network": return "Không kết nối được dịch vụ nhận dạng giọng nói. Kiểm tra Internet và thử lại.";
    case "language-not-supported": return "Dịch vụ nhận dạng trên trình duyệt này chưa hỗ trợ tiếng Việt.";
    default: return "Không thể nhận dạng giọng nói. Bạn có thể thử lại hoặc nhập tin nhắn bằng bàn phím.";
  }
}

// One microphone owner across full-page and floating composers.
let cancelActiveInput: (() => void) | null = null;

export function cancelSpeechInput() { cancelActiveInput?.(); }

type SpeechInputOptions = {
  input: () => InputTarget | null;
  onText: (value: string) => void;
  onError: (message: string) => void;
  create?: () => BrowserSpeechRecognition;
};

export class SpeechInputSession {
  private phase: SpeechPhase = "idle";
  private listeners = new Set<() => void>();
  private recognition: BrowserSpeechRecognition | null = null;
  private stopTimer: ReturnType<typeof setTimeout> | undefined;
  private lastValue = "";

  constructor(private options: SpeechInputOptions | null = null) {}

  bind(options: SpeechInputOptions) { this.cancel(); this.options = options; }

  getSnapshot = () => this.phase;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(phase: SpeechPhase) { this.phase = phase; this.listeners.forEach(listener => listener()); }

  start() {
    if (this.recognition) return;
    const options = this.options;
    if (!options) return;
    const input = options.input();
    const Constructor = recognitionConstructor();
    const create = options.create ?? (Constructor ? () => new Constructor() : null);
    if (!input || !create) return;
    cancelSpeechInput();
    const before = input.value.slice(0, input.selectionStart);
    const after = input.value.slice(input.selectionEnd);
    const limit = input.maxLength > 0 ? input.maxLength : Infinity;
    if (before.length + after.length >= limit) {
      options.onError(`Tin nhắn đã đạt giới hạn ${limit.toLocaleString("vi-VN")} ký tự.`);
      return;
    }
    this.lastValue = input.value;
    try {
      const recognition = create();
      this.recognition = recognition;
      cancelActiveInput = this.cancel;
      recognition.lang = "vi-VN";
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onstart = () => { if (this.recognition === recognition && this.phase === "starting") this.publish("listening"); };
      recognition.onresult = ({ results }) => {
        if (this.recognition !== recognition) return;
        // Never overwrite manual edits, cleared drafts or a different conversation.
        if (options.input()?.value !== this.lastValue) { this.cancel(); return; }
        // Results contain the whole session: interim hypotheses replace earlier ones.
        const transcript = Array.from(results, result => result[0]?.transcript.trim() ?? "").filter(Boolean).join(" ");
        if (!transcript) return;
        const left = before && !/\s$/.test(before) ? " " : "";
        const right = after && !/^[\s.,!?;:]/.test(after) ? " " : "";
        const available = Math.max(0, limit - before.length - after.length - left.length - right.length);
        const spoken = transcript.slice(0, available).replace(/[\uD800-\uDBFF]$/, "");
        if (spoken) {
          this.lastValue = `${before}${left}${spoken}${right}${after}`;
          options.onText(this.lastValue);
        }
        if (spoken.length < transcript.length) {
          this.cancel();
          options.onError(`Đã dừng nhập giọng nói vì tin nhắn đạt giới hạn ${limit.toLocaleString("vi-VN")} ký tự.`);
        }
      };
      recognition.onerror = ({ error }) => {
        if (this.recognition !== recognition) return;
        this.cancel();
        if (error !== "aborted") options.onError(speechErrorMessage(error));
      };
      recognition.onend = () => {
        if (this.recognition !== recognition) return;
        this.release();
      };
      this.publish("starting");
      recognition.start();
    } catch {
      this.cancel();
      options.onError(speechErrorMessage("start-failed"));
    }
  }

  stop() {
    if (!this.recognition) return;
    if (this.phase === "starting" || this.phase === "stopping") { this.cancel(); return; }
    this.publish("stopping");
    // Keep result handlers until end so the last spoken words can be finalized.
    this.stopTimer = setTimeout(() => this.cancel(), 3_000);
    try { this.recognition.stop(); } catch { this.cancel(); }
  }

  cancel = () => {
    const recognition = this.recognition;
    if (!recognition) return;
    this.release();
    try { recognition.abort(); } catch { /* The browser may already have ended it. */ }
  };

  reconcile() { if (this.recognition && this.options?.input()?.value !== this.lastValue) this.cancel(); }

  private release() {
    if (this.recognition) {
      this.recognition.onstart = this.recognition.onend = this.recognition.onresult = this.recognition.onerror = null;
    }
    clearTimeout(this.stopTimer);
    this.recognition = null;
    if (cancelActiveInput === this.cancel) cancelActiveInput = null;
    this.publish("idle");
  }
}
