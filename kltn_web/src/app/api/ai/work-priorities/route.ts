import { z } from "zod";
import { getActor } from "@/lib/actor";
import { AppError } from "@/lib/errors";
import { assertAiDomainAccess, buildAiAccessContext } from "@/modules/ai/permissions";
import { AI_PROVIDER_NAMES } from "@/modules/ai/provider-catalog";
import {
  generateWorkPriorityAnalysis,
  getMyWorkPriorityCandidates,
  type WorkPriorityProviderProgress,
} from "@/modules/ai/work-priority-analysis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RequestSchema = z.object({
  period: z.string().trim().max(20).optional(),
  categoryId: z.string().trim().max(50).optional(),
  provider: z.enum(AI_PROVIDER_NAMES).optional(),
});

type StreamEvent =
  | ({ type: "model" } & WorkPriorityProviderProgress)
  | { type: "result"; data: Awaited<ReturnType<typeof generateWorkPriorityAnalysis>> }
  | { type: "empty" }
  | { type: "error"; message: string };

function streamResponse(run: (send: (event: StreamEvent) => void) => Promise<void>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: StreamEvent) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      try {
        await run(send);
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function POST(request: Request) {
  try {
    const actor = await getActor();
    if (!actor) {
      return Response.json({ success: false, message: "Vui lòng đăng nhập." }, { status: 401 });
    }
    const access = await buildAiAccessContext(actor);
    assertAiDomainAccess(access, "tasks");

    const parsed = RequestSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return Response.json({ success: false, message: "Bộ lọc công việc hoặc model AI không hợp lệ." }, { status: 422 });
    }

    const candidates = await getMyWorkPriorityCandidates({
      actor,
      period: parsed.data.period || undefined,
      categoryId: parsed.data.categoryId || undefined,
    });

    if (candidates.length === 0) {
      return streamResponse(async (send) => send({ type: "empty" }));
    }

    return streamResponse(async (send) => {
      try {
        const result = await generateWorkPriorityAnalysis({
          candidates,
          requestedProvider: parsed.data.provider,
          onProviderStart: (progress) => send({ type: "model", ...progress }),
        });
        send({ type: "result", data: result });
      } catch (error) {
        send({ type: "error", message: error instanceof AppError ? error.userMessage : "AI đang gặp sự cố" });
      }
    });
  } catch (error) {
    if (error instanceof AppError) {
      return Response.json(
        { success: false, message: error.userMessage },
        { status: error.httpStatus },
      );
    }
    return Response.json({ success: false, message: "AI đang gặp sự cố" }, { status: 500 });
  }
}
