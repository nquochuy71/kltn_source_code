import { getActor } from "@/lib/actor";
import { subscribeNotification, type NotificationEvent } from "@/lib/notification-realtime";

// SSE realtime cho notifications. Cần Node runtime + dynamic (không cache/stream).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export async function GET(req: Request) {
  const actor = await getActor();
  if (!actor) {
    return new Response("Unauthorized", { status: 401 });
  }

  const userId = actor.userId;
  const encoder = new TextEncoder();
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let unsub: () => void = () => {};
  let closed = false;

  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (heartbeat) clearInterval(heartbeat);
    unsub();
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };

      // Gợi ý EventSource tự reconnect sau 3 giây nếu mất kết nối + báo sẵn sàng
      send("retry: 3000\n\n");
      send("event: ready\ndata: {}\n\n");

      unsub = subscribeNotification(userId, (e: NotificationEvent) => {
        send(`data: ${JSON.stringify(e)}\n\n`);
      });

      // Heartbeat định kỳ giữ kết nối sống (comment frame)
      heartbeat = setInterval(() => {
        send(": ping\n\n");
      }, 25_000);

      req.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {
          // Stream đã đóng
        }
      });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
