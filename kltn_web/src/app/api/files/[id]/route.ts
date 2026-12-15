import { getActor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { loadFile } from "@/lib/storage";
import { getCustomerScopeWhere, getSubordinateUserIds } from "@/lib/rbac";
import { assertTaskAccess } from "@/modules/ops/service";
import { audit } from "@/lib/audit";
import { TASK_INSTRUCTION_FOLDER } from "@/modules/tasks/instruction-files";

const MIME_FIX: Record<string, string> = {
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/x-m4a": "audio/mp4",
  "audio/x-mp3": "audio/mpeg",
  "video/x-m4v": "video/mp4",
};

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const actor = await getActor();
  if (!actor) return new Response("Unauthorized", { status: 401 });

  const { id } = await params;
  const att = await prisma.attachment.findFirst({
    where: { id, deletedAt: null },
    include: { task: { select: {
      id: true, deletedAt: true, customerId: true, managerId: true, assigneeId: true, executorId: true,
      customer: { select: { managerId: true, assigneeId: true, executorId: true } },
      parentTask: { select: { managerId: true, assigneeId: true } },
      children: { where: { deletedAt: null }, select: { executorId: true, assigneeId: true } },
    } } },
  });
  if (!att?.storageKey) return new Response("Not found", { status: 404 });
  const isTaskInstruction = att.storageKey.startsWith(`${TASK_INSTRUCTION_FOLDER}/`);
  if (isTaskInstruction && !att.task) return new Response("Not found", { status: 404 });

  if (att.task) {
    if (att.task.deletedAt) return new Response("Not found", { status: 404 });
    try { assertTaskAccess(actor, att.task, "read", actor.role === "CEO" ? [] : await getSubordinateUserIds(actor.userId)); }
    catch { return new Response("Forbidden", { status: 403 }); }
  } else if (att.customerId) {
    const scopeWhere = await getCustomerScopeWhere({
      userId: actor.userId,
      role: actor.role,
    });
    const allowed = await prisma.customer.findFirst({
      where: {
        id: att.customerId,
        ...scopeWhere,
      },
      select: { id: true },
    });
    if (!allowed) return new Response("Forbidden", { status: 403 });
  }

  let buf: Buffer;
  try {
    buf = await loadFile(att.storageKey);
  } catch {
    return new Response("File missing", { status: 404 });
  }

  const raw = att.contentType ?? "application/octet-stream";
  const ct = MIME_FIX[raw.toLowerCase()] ?? raw;
  const forceDownload = new URL(req.url).searchParams.get("download") === "1";
  const inlineOk = !forceDownload && /^(application\/pdf|image\/(png|jpe?g|gif|webp)|audio\/|video\/|text\/plain)/i.test(ct);
  const safeName = att.originalName.replace(/[\r\n\\/\"]+/g, "_");
  const asciiName = safeName.replace(/[^\x20-\x7E]/g, "_");
  const disposition = `${inlineOk ? "inline" : "attachment"}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`;
  const total = buf.length;

  const baseHeaders: Record<string, string> = {
    "Content-Type": ct,
    "Content-Disposition": disposition,
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
    "Cache-Control": isTaskInstruction ? "private, no-store" : "private, max-age=86400",
  };

  await audit({ userId: actor.userId, action: isTaskInstruction ? "tasks.readInstructions" : "tasks.downloadDeliverable", entityType: "Attachment", entityId: att.id, detail: att.originalName.slice(0, 160) });
  const range = req.headers.get("range");
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (m) {
    const start = m[1] ? parseInt(m[1], 10) : 0;
    let end = m[2] ? parseInt(m[2], 10) : total - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
      return new Response("Range Not Satisfiable", {
        status: 416,
        headers: { "Content-Range": `bytes */${total}`, "Accept-Ranges": "bytes" },
      });
    }
    if (end >= total) end = total - 1;
    const chunk = buf.subarray(start, end + 1);
    return new Response(new Uint8Array(chunk), {
      status: 206,
      headers: {
        ...baseHeaders,
        "Content-Range": `bytes ${start}-${end}/${total}`,
        "Content-Length": String(chunk.length),
      },
    });
  }

  return new Response(new Uint8Array(buf), {
    headers: { ...baseHeaders, "Content-Length": String(total) },
  });
}
