export type DictationPhase = 'idle' | 'requesting' | 'listening' | 'stopping';
export class DictationError extends Error {
  constructor(message: string, public readonly settings = false) { super(message); }
}
export interface DictationDriver {
  available(): boolean;
  permission(): Promise<{ granted: boolean; canAskAgain: boolean; restricted?: boolean }>;
  ready(): Promise<boolean>;
  subscribe(events: { start(): void; result(text: string): void; error(code: string): void; end(): void }): () => void;
  start(): void;
  stop(): void;
  abort(): Promise<void>;
}

let active: DictationSession | null = null;
let draining: Promise<unknown> = Promise.resolve();

export function dictationMessage(code: string) {
  switch (code) {
    case 'not-allowed': case 'service-not-allowed': return 'Ứng dụng hoặc dịch vụ nhận dạng chưa được cấp quyền micro. Vui lòng kiểm tra trong Cài đặt.';
    case 'audio-capture': return 'Không truy cập được micro. Kiểm tra micro hoặc ứng dụng đang sử dụng micro.';
    case 'language-not-supported': return 'Dịch vụ nhận dạng trên máy chưa hỗ trợ tiếng Việt.';
    case 'network': return 'Không kết nối được dịch vụ nhận dạng. Kiểm tra Internet và thử lại.';
    case 'no-speech': case 'speech-timeout': return 'Chưa nghe được giọng nói. Bấm micro để thử lại.';
    case 'busy': case 'too-many-requests': return 'Dịch vụ nhận dạng đang bận. Vui lòng thử lại sau ít giây.';
    case 'interrupted': return 'Nhập giọng nói đã dừng do âm thanh bị gián đoạn.';
    default: return 'Không thể nhận dạng giọng nói lúc này. Bạn có thể thử lại hoặc nhập bằng bàn phím.';
  }
}

export class DictationSession {
  private phase: DictationPhase = 'idle';
  private listeners = new Set<() => void>();
  private version = 0;
  private driver: DictationDriver | null = null;
  private unsubscribe: (() => void) | undefined;
  private timeout: ReturnType<typeof setTimeout> | undefined;
  private started = false;
  private permissionPending = false;
  private lastValue = '';
  private binding: { value(): string; change(value: string): void; error(error: DictationError): void; maxLength: number } | null = null;

  constructor(private readonly load: () => Promise<DictationDriver>) {}
  bind(binding: NonNullable<DictationSession['binding']>) { this.cancel(); this.binding = binding; }
  getSnapshot = () => this.phase;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(phase: DictationPhase) { this.phase = phase; this.listeners.forEach(listener => listener()); }

  start = async () => {
    if (this.phase !== 'idle' || !this.binding) return;
    active?.cancel();
    active = this;
    const version = ++this.version;
    const binding = this.binding;
    const base = binding.value();
    const valid = () => version === this.version && active === this;
    this.lastValue = base;
    this.publish('requesting');
    try {
      if (base.length >= binding.maxLength) throw new DictationError(`Tin nhắn đã đạt giới hạn ${binding.maxLength} ký tự.`);
      const driver = await this.load();
      if (!valid()) return;
      if (!driver.available()) throw new DictationError('Máy chưa có dịch vụ nhận dạng giọng nói khả dụng. Kiểm tra dịch vụ giọng nói trong cài đặt thiết bị.');
      this.permissionPending = true;
      let permission: Awaited<ReturnType<DictationDriver['permission']>>;
      try { permission = await driver.permission(); }
      finally { if (valid()) this.permissionPending = false; }
      if (!valid()) return;
      if (!permission.granted) throw new DictationError(permission.restricted ? 'Nhận dạng giọng nói đang bị giới hạn trong cài đặt thiết bị.' : dictationMessage('not-allowed'), !permission.canAskAgain || permission.restricted);
      await draining;
      if (!valid()) return;
      if (!await driver.ready()) throw new DictationError(dictationMessage('busy'));
      if (!valid()) return;
      this.driver = driver;
      let receivedText = false;
      this.unsubscribe = driver.subscribe({
        start: () => { if (valid() && this.phase === 'requesting') this.publish('listening'); },
        result: text => {
          if (!valid()) return;
          if (binding.value() !== this.lastValue) { this.cancel(); return; }
          const transcript = text.trim();
          if (!transcript) return;
          const separator = base && !/\s$/.test(base) ? ' ' : '';
          const available = Math.max(0, binding.maxLength - base.length - separator.length);
          const spoken = transcript.slice(0, available).replace(/[\uD800-\uDBFF]$/, '');
          if (spoken) { receivedText = true; this.lastValue = `${base}${separator}${spoken}`; binding.change(this.lastValue); }
          if (spoken.length < transcript.length) {
            this.cancel(); binding.error(new DictationError(`Đã dừng nhập giọng nói vì tin nhắn đạt giới hạn ${binding.maxLength} ký tự.`));
          }
        },
        error: code => {
          if (!valid()) return;
          this.cancel();
          if (code !== 'aborted') binding.error(new DictationError(dictationMessage(code), code === 'not-allowed' || code === 'service-not-allowed'));
        },
        end: () => {
          if (!valid()) return;
          this.version++; this.release();
          if (!receivedText) binding.error(new DictationError(dictationMessage('no-speech')));
        },
      });
      this.started = true;
      driver.start();
    } catch (error) {
      if (!valid()) return;
      this.cancel();
      binding.error(error instanceof DictationError ? error : new DictationError(dictationMessage('unknown')));
    }
  };

  stop = () => {
    if (this.phase !== 'listening' || !this.driver) { this.cancel(); return; }
    this.publish('stopping');
    this.timeout = setTimeout(this.cancel, 3_000);
    try { this.driver.stop(); } catch { this.cancel(); }
  };

  cancel = () => {
    this.version++;
    const driver = this.started ? this.driver : null;
    this.release();
    if (driver) {
      const previous = draining;
      try { draining = Promise.allSettled([previous, driver.abort()]); }
      catch { draining = previous; }
    }
  };

  reconcile() { if (this.phase !== 'idle' && this.binding?.value() !== this.lastValue) this.cancel(); }

  handleAppState = (state: string) => {
    // Permission dialogs temporarily pause Android too. No microphone is started
    // until permission resolves and the app returns to the foreground.
    if ((state === 'background' && !this.permissionPending) || (state === 'inactive' && this.phase === 'listening')) this.cancel();
  };

  private release() {
    clearTimeout(this.timeout);
    this.unsubscribe?.(); this.unsubscribe = undefined;
    this.driver = null; this.started = false; this.permissionPending = false;
    if (active === this) active = null;
    if (this.phase !== 'idle') this.publish('idle');
  }
}
