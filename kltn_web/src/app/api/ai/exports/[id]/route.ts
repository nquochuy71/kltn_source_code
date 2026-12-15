import { loadAiExportDownload } from "@/modules/ai/export-download";
import { getActor } from "@/lib/actor";
import { AppError } from "@/lib/errors";
import { buildAiAccessContext } from "@/modules/ai/permissions";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await getActor();
    if (!actor) return new Response("Unauthorized", { status: 401 });

    const file = await loadAiExportDownload(await buildAiAccessContext(actor), (await params).id);
    const buffer = file.buffer;
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename="${encodeURIComponent(file.name)}"`,
        "Content-Length": String(buffer.length),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof AppError) {
      return new Response(error.userMessage, { status: error.httpStatus });
    }
    return new Response("Không thể tải tệp.", { status: 500 });
  }
}

