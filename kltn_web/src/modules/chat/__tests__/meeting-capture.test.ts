import { afterEach, describe, expect, it, vi } from "vitest";
import { startMeetingCapture } from "../meeting-capture";
import { MEETING_MAX_MINUTES, MEETING_PART_MINUTES } from "../meeting-minutes-schema";

class Track extends EventTarget {
  kind = "audio";
  readyState = "live";
  stop = vi.fn();
  getSettings = () => ({ displaySurface: "browser" });
}

function stream(audio: Track[], video: Track[] = []) {
  return {
    getAudioTracks: () => audio,
    getVideoTracks: () => video,
    getTracks: () => [...audio, ...video],
  };
}

function browser(tab: ReturnType<typeof stream>, microphone: ReturnType<typeof stream>) {
  const getUserMedia = vi.fn().mockResolvedValue(microphone);
  vi.stubGlobal("navigator", {
    mediaDevices: { getDisplayMedia: vi.fn().mockResolvedValue(tab), getUserMedia },
  });
  const output = new Track();
  const connectSource = vi.fn();
  const close = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("AudioContext", class {
    state = "running";
    resume = async () => undefined;
    close = close;
    createMediaStreamDestination = () => ({ stream: stream([output]) });
    createMediaStreamSource = (source: unknown) => ({
      connect: (gain: unknown) => { connectSource(source); return gain; },
    });
    createGain = () => ({ gain: { value: 1 }, connect: vi.fn() });
  });
  let started = 0;
  vi.stubGlobal("MediaRecorder", class {
    static isTypeSupported = () => true;
    state = "inactive";
    index = 0;
    onstart: (() => void) | null = null;
    ondataavailable: ((event: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    start = () => {
      this.index = ++started;
      this.state = "recording";
      this.onstart?.();
    };
    stop = () => {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob([`part-${this.index}`]) });
      this.onstop?.();
    };
  });
  return { getUserMedia, connectSource, close, output };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("meeting audio capture", () => {
  it("releases the tab and skips microphone permission when the tab has no audio", async () => {
    const video = new Track();
    const { getUserMedia, close } = browser(stream([], [video]), stream([]));

    await expect(startMeetingCapture(new AbortController().signal, vi.fn())).rejects.toThrow("chia sẻ âm thanh");
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(video.stop).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it("mixes both sources and preserves the recorded audio if tab sharing ends", async () => {
    const video = new Track();
    const remoteAudio = new Track();
    const localAudio = new Track();
    const tab = stream([remoteAudio], [video]);
    const microphone = stream([localAudio]);
    const { connectSource, output } = browser(tab, microphone);
    const onStop = vi.fn();
    await startMeetingCapture(new AbortController().signal, onStop);

    video.dispatchEvent(new Event("ended"));

    expect(connectSource.mock.calls).toEqual([[tab], [microphone]]);
    expect(onStop).toHaveBeenCalledWith({
      parts: [expect.objectContaining({ type: "audio/webm", size: 6 })],
      reason: "interrupted",
      droppedPart: false,
    });
    [video, remoteAudio, localAudio, output].forEach((track) => expect(track.stop).toHaveBeenCalledOnce());
  });

  it("rotates the encoder every 15 minutes without ending the mixed stream and stops at one hour", async () => {
    vi.useFakeTimers();
    const video = new Track();
    const remoteAudio = new Track();
    const localAudio = new Track();
    const { output } = browser(stream([remoteAudio], [video]), stream([localAudio]));
    const onStop = vi.fn();
    await startMeetingCapture(new AbortController().signal, onStop);

    vi.advanceTimersByTime(MEETING_PART_MINUTES * 60_000);
    expect(output.stop).not.toHaveBeenCalled();
    expect(onStop).not.toHaveBeenCalled();
    vi.advanceTimersByTime((MEETING_MAX_MINUTES - MEETING_PART_MINUTES) * 60_000);

    expect(onStop).toHaveBeenCalledOnce();
    const { parts, reason } = onStop.mock.calls[0][0] as { parts: Blob[]; reason: string };
    expect(reason).toBe("limit");
    expect(await Promise.all(parts.map((part) => part.text()))).toEqual(["part-1", "part-2", "part-3", "part-4"]);
    expect(output.stop).toHaveBeenCalledOnce();
  });
});
