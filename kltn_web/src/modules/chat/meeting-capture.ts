import { MEETING_AUDIO_MIME, MEETING_MAX_BYTES, MEETING_MAX_MINUTES, MEETING_MAX_PARTS, MEETING_PART_MINUTES } from "./meeting-minutes-schema";

type StopReason = "manual" | "limit" | "interrupted";
type CaptureResult = { parts: Blob[]; reason: StopReason; droppedPart: boolean };
const PART_ROTATE_BYTES = MEETING_MAX_BYTES - 1024 * 1024;

export function supportsMeetingCapture() {
  return !!navigator.mediaDevices?.getDisplayMedia
    && !!navigator.mediaDevices.getUserMedia
    && typeof AudioContext !== "undefined"
    && typeof MediaRecorder !== "undefined"
    && MediaRecorder.isTypeSupported(MEETING_AUDIO_MIME);
}

export async function startMeetingCapture(
  signal: AbortSignal,
  onStop: (result: CaptureResult) => void,
) {
  if (!supportsMeetingCapture()) throw new Error("Hãy mở hệ thống bằng Chrome trên máy tính qua HTTPS.");
  signal.throwIfAborted();

  const context = new AudioContext();
  const resume = context.resume().catch(() => undefined);
  let tab: MediaStream | undefined;
  let mic: MediaStream | undefined;
  let output: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let rotationTimer: ReturnType<typeof setTimeout> | undefined;
  let reason: StopReason | undefined;
  let delivered = false;
  let nextIndex = 0;
  let droppedPart = false;
  const parts: Blob[] = [];
  const openRecorders = new Set<MediaRecorder>();

  function release() {
    signal.removeEventListener("abort", discard);
    clearTimeout(deadline);
    clearTimeout(rotationTimer);
    for (const stream of [tab, mic, output]) {
      stream?.getTracks().forEach((track) => track.stop());
    }
    if (context.state !== "closed") void context.close().catch(() => undefined);
  }

  function discard() {
    delivered = true;
    for (const open of openRecorders) {
      open.onstart = null;
      open.ondataavailable = null;
      open.onstop = null;
      if (open.state !== "inactive") open.stop();
    }
    openRecorders.clear();
    release();
  }

  function finish() {
    if (!reason || delivered || openRecorders.size > 0) return;
    delivered = true;
    release();
    onStop({ parts: parts.filter(Boolean), reason, droppedPart });
  }

  function stop(stopReason: StopReason) {
    if (reason || delivered) return;
    reason = stopReason;
    clearTimeout(rotationTimer);
    for (const open of openRecorders) {
      if (open.state !== "inactive") open.stop();
    }
    finish();
  }

  function rotate() {
    if (reason || delivered) return;
    clearTimeout(rotationTimer);
    if (nextIndex === MEETING_MAX_PARTS) {
      stop("limit");
      return;
    }
    try {
      startPart();
    } catch {
      stop("interrupted");
    }
  }

  function startPart() {
    if (!output) return;
    const previous = recorder;
    const current = new MediaRecorder(output, { mimeType: MEETING_AUDIO_MIME, audioBitsPerSecond: 48_000 });
    const index = nextIndex++;
    const chunks: Blob[] = [];
    let size = 0;

    current.onstart = () => {
      if (reason || delivered) return;
      // Keep the outgoing recorder running until the next independent WebM has started.
      if (previous?.state === "recording") previous.stop();
      if (nextIndex < MEETING_MAX_PARTS) {
        rotationTimer = setTimeout(rotate, MEETING_PART_MINUTES * 60_000);
      }
    };
    current.ondataavailable = ({ data }) => {
      if (data.size && size <= MEETING_MAX_BYTES) {
        chunks.push(data);
        size += data.size;
      }
      if (current === recorder && size >= PART_ROTATE_BYTES) rotate();
    };
    current.onstop = () => {
      openRecorders.delete(current);
      if (size > MEETING_MAX_BYTES || size === 0) {
        droppedPart = true;
      } else {
        parts[index] = new Blob(chunks, { type: MEETING_AUDIO_MIME });
      }
      if (current === recorder && !reason) stop("interrupted");
      finish();
    };

    openRecorders.add(current);
    recorder = current;
    try {
      current.start(1_000);
    } catch (error) {
      openRecorders.delete(current);
      recorder = previous;
      throw error;
    }
  }

  signal.addEventListener("abort", discard, { once: true });
  try {
    const displayOptions = {
      video: { displaySurface: "browser" },
      audio: true,
      selfBrowserSurface: "exclude",
      monitorTypeSurfaces: "exclude",
      surfaceSwitching: "exclude",
      systemAudio: "exclude",
    };
    tab = await navigator.mediaDevices.getDisplayMedia(displayOptions);
    signal.throwIfAborted();
    const videoTrack = tab.getVideoTracks()[0];
    if (videoTrack?.getSettings().displaySurface !== "browser" || tab.getAudioTracks().length === 0) {
      throw new Error("Hãy chọn tab Google Meet và bật chia sẻ âm thanh của tab.");
    }

    mic = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: false,
    });
    signal.throwIfAborted();
    await resume;
    if (context.state !== "running") throw new Error("Trình duyệt chưa cho phép xử lý âm thanh.");
    const tracks = [...tab.getTracks(), ...mic.getAudioTracks()];
    if (tracks.some((track) => track.readyState !== "live")) {
      throw new Error("Tab Meet hoặc microphone đã ngừng chia sẻ. Hãy thử lại.");
    }

    const destination = context.createMediaStreamDestination();
    destination.channelCount = 1;
    output = destination.stream;
    for (const stream of [tab, mic]) {
      const gain = context.createGain();
      gain.gain.value = 0.7;
      context.createMediaStreamSource(stream).connect(gain).connect(destination);
    }

    for (const track of tracks) {
      track.addEventListener("ended", () => stop("interrupted"), { once: true });
    }
    // Record only the mixed audio. Keep the tab sharing track open throughout the meeting.
    startPart();
    deadline = setTimeout(() => stop("limit"), MEETING_MAX_MINUTES * 60_000);
    return { stop: () => stop("manual"), discard };
  } catch (error) {
    discard();
    throw error;
  }
}
