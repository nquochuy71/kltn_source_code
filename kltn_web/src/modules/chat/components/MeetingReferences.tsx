"use client";

import { ExternalLink, Link2, Loader2, Sparkles, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { requestJson } from "../client";
import {
  MEETING_REFERENCE_LABELS,
  type MeetingReferenceItem,
  type MeetingReferencePanelData,
} from "../meeting-reference-schema";

const button = "inline-flex items-center gap-1.5 rounded-md border border-brand-200 px-2.5 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-50";
const keyFor = (item: MeetingReferenceItem) => `${item.type}:${item.id}`;

function ReferenceLink({ item }: { item: MeetingReferenceItem }) {
  return (
    <div className="min-w-0">
      <a href={item.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-medium text-brand-700 hover:underline">
        {item.title}<ExternalLink size={12} className="shrink-0" aria-hidden="true" />
      </a>
      <p className="text-xs text-zinc-500">{MEETING_REFERENCE_LABELS[item.type]}{item.detail && ` · ${item.detail}`}</p>
    </div>
  );
}

export function MeetingReferences({ inviteId, isOwner, approvedAt, onLinksChanged }: {
  inviteId: string;
  isOwner: boolean;
  approvedAt: string | null;
  onLinksChanged?: () => void;
}) {
  const endpoint = `/api/chat/meetings/${encodeURIComponent(inviteId)}/minutes/references`;
  const controller = useRef<AbortController | null>(null);
  const [panel, setPanel] = useState<MeetingReferencePanelData | null>(null);
  const [busy, setBusy] = useState<"suggest" | "link" | "unlink" | null>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    controller.current = request;
    return () => request.abort();
  }, [endpoint]);

  useEffect(() => {
    const request = new AbortController();
    let poll: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      try {
        const data = await requestJson<MeetingReferencePanelData>(endpoint, { signal: request.signal });
        if (request.signal.aborted) return;
        setPanel(data);
        setLoadError("");
        if (data.analysis.status === "processing") poll = setTimeout(() => void load(), 2_500);
      } catch (failure) {
        if (!request.signal.aborted) setLoadError(failure instanceof Error ? failure.message : "Không tải được hồ sơ liên quan.");
      }
    }
    void load();
    return () => { request.abort(); clearTimeout(poll); };
  }, [endpoint, approvedAt, reload]);

  async function run(action: "suggest" | "link" | "unlink", item?: MeetingReferenceItem) {
    const signal = controller.current?.signal;
    if (!isOwner || !signal || busy) return;
    setBusy(action);
    setError("");
    try {
      if (action === "suggest") {
        const result = await requestJson<{ status: "ready" | "processing" }>(endpoint, {
          method: "POST", keepalive: true, body: JSON.stringify({ action }),
        });
        if (!signal.aborted && result.status === "processing") {
          setPanel((current) => current ? { ...current, analysis: { status: "processing" } } : current);
        }
      } else if (item) {
        const target = { type: item.type, id: item.id };
        const result = await requestJson<MeetingReferenceItem[]>(endpoint, { method: "POST", signal, body: JSON.stringify({ action, target }) });
        if (!signal.aborted) {
          setPanel((current) => current ? { ...current, items: result } : current);
          onLinksChanged?.();
        }
      }
      if (!signal.aborted) setReload((value) => value + 1);
    } catch (failure) {
      if (!signal.aborted) setError(failure instanceof Error ? failure.message : "Không thể xử lý hồ sơ liên quan.");
    } finally {
      if (!signal.aborted) setBusy(null);
    }
  }

  const items = panel?.items;
  const analysis = panel?.analysis;
  const suggestions = analysis?.status === "ready" ? analysis.suggestions : null;
  const processing = busy === "suggest" || analysis?.status === "processing";
  if (!isOwner && !items?.length && !loadError) return null;
  const linked = new Set(items?.map(keyFor));
  return (
    <section className="space-y-3 rounded-lg border border-brand-200 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold text-zinc-900"><Link2 size={16} aria-hidden="true" /> Hồ sơ liên quan</h3>
        {isOwner && (analysis?.status === "idle" || analysis?.status === "failed") && (
          <button type="button" className={button} disabled={busy !== null} onClick={() => void run("suggest")}>
            {busy === "suggest" ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
            {busy === "suggest" ? "Đang đối chiếu…" : analysis.status === "failed" ? "Thử lại" : "Gợi ý liên kết"}
          </button>
        )}
      </div>

      {!items && !loadError && <p role="status" className="text-xs text-zinc-500">Đang tải hồ sơ liên quan…</p>}
      {loadError && (
        <div className="space-y-2">
          <p role="alert" className="text-xs text-red-700">{loadError}</p>
          <button type="button" className={button} onClick={() => { setLoadError(""); setReload((value) => value + 1); }}>Tải lại</button>
        </div>
      )}
      {processing && <p role="status" className="text-xs text-zinc-500">Đang phân tích. Bạn có thể đóng biên bản và xem lại sau.</p>}
      {analysis?.status === "failed" && !processing && <p role="alert" className="text-xs text-red-700">{analysis.message}</p>}
      {items?.length === 0 && <p className="text-xs text-zinc-500">Chưa có hồ sơ được liên kết.</p>}
      {!!items?.length && (
        <ul className="divide-y divide-zinc-100">
          {items.map((item) => (
            <li key={keyFor(item)} className="flex items-center justify-between gap-3 py-2">
              <ReferenceLink item={item} />
              {isOwner && (
                <button type="button" className={button} disabled={busy !== null} onClick={() => void run("unlink", item)} aria-label={`Gỡ liên kết ${item.title}`}>
                  <X size={14} aria-hidden="true" /> Gỡ
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {suggestions?.length === 0 && <p role="status" className="text-xs text-zinc-500">Chưa có đề cập đủ rõ để đối chiếu hồ sơ.</p>}
      {suggestions?.map((suggestion) => (
        <div key={`${suggestion.type}:${suggestion.recommendedId ?? suggestion.evidence}`} className="space-y-2 rounded-lg bg-brand-50 p-3">
          <p className="text-xs font-semibold text-brand-700">{MEETING_REFERENCE_LABELS[suggestion.type]}</p>
          <blockquote className="border-l-2 border-brand-200 pl-2 text-xs text-zinc-700">“{suggestion.evidence}”</blockquote>
          <p className="text-xs text-zinc-600">{suggestion.reason}</p>
          {suggestion.candidates.map((item) => (
            <div key={keyFor(item)} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-brand-100 bg-white p-2">
              <ReferenceLink item={item} />
              <button
                type="button" className={button} disabled={busy !== null || linked.has(keyFor(item))}
                onClick={() => void run("link", item)}
              >
                {linked.has(keyFor(item)) ? "Đã liên kết" : suggestion.recommendedId === item.id ? "Xác nhận gợi ý" : "Chọn hồ sơ này"}
              </button>
            </div>
          ))}
        </div>
      ))}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </section>
  );
}
