import { getActor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { loadFile } from "@/lib/storage";

const CONTENT_TYPE_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const actor = await getActor();
  if (!actor) return new Response("Unauthorized", { status: 401 });

  const { id } = await params;
  const [requester, target] = await Promise.all([
    prisma.user.findFirst({
      where: { id: actor.userId, active: true, deletedAt: null },
      select: { id: true },
    }),
    prisma.user.findFirst({
      where: { id, active: true, deletedAt: null },
      select: { employeeProfile: { select: { avatarKey: true } } },
    }),
  ]);

  if (!requester) return new Response("Forbidden", { status: 403 });
  const avatarKey = target?.employeeProfile?.avatarKey;
  if (!avatarKey) return new Response("Not found", { status: 404 });

  let buffer: Buffer;
  try {
    buffer = await loadFile(avatarKey);
  } catch {
    return new Response("Not found", { status: 404 });
  }

  const extension = avatarKey.split(".").pop()?.toLowerCase() ?? "";
  const contentType = CONTENT_TYPE_BY_EXTENSION[extension];
  if (!contentType) return new Response("Unsupported image type", { status: 415 });

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(buffer.length),
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
