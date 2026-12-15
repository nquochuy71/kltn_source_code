import { PassThrough, Readable } from "node:stream";
import * as archiver from "archiver";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { streamFile } from "@/lib/storage";
import { getCustomerScopeWhere } from "@/lib/rbac";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  const task = await prisma.task.findFirst({ where: { id, deletedAt: null }, select: { id: true, title: true, customerId: true, managerId: true, assigneeId: true, executorId: true } });
  if (!task) return new Response("Not found", { status: 404 });
  const direct = [task.managerId, task.assigneeId, task.executorId].includes(session.user.id);
  if (session.user.role !== "CEO" && !direct) {
    if (!task.customerId) return new Response("Forbidden", { status: 403 });
    const scopeWhere = await getCustomerScopeWhere({ userId: session.user.id, role: session.user.role });
    const allowed = await prisma.customer.findFirst({ where: { id: task.customerId, ...scopeWhere }, select: { id: true } });
    if (!allowed) return new Response("Forbidden", { status: 403 });
  }
  const items = await prisma.taskDeliverable.findMany({ where: { deletedAt: null, task: { OR: [{ id }, { parentTaskId: id }] } }, include: { attachment: { select: { storageKey: true, originalName: true } }, task: { select: { title: true } } }, orderBy: { createdAt: "asc" } });
  const output = new PassThrough();
  const archive = new archiver.ZipArchive({ zlib: { level: 6 } });
  archive.on("error", (error: Error) => output.destroy(error));
  archive.pipe(output);
  void (async () => {
    const links: Array<{ task: string; title: string; url: string }> = [];
    for (const item of items) {
      if (item.type === "LINK" && item.url) { links.push({ task: item.task.title, title: item.title, url: item.url }); continue; }
      if (!item.attachment?.storageKey) continue;
      const fileStream = await streamFile(item.attachment.storageKey);
      const nodeStream = Readable.fromWeb(fileStream as unknown as Parameters<typeof Readable.fromWeb>[0]);
      const taskPrefix = item.task.title.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 60);
      archive.append(nodeStream, { name: `${taskPrefix}/${item.attachment.originalName.replace(/[\\/\r\n]+/g, "_")}` });
    }
    if (links.length) archive.append(JSON.stringify(links, null, 2), { name: "links.json" });
    await archive.finalize();
  })().catch((error) => output.destroy(error));
  return new Response(Readable.toWeb(output) as unknown as ReadableStream, { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${task.title.replace(/[^\w-]+/g, "_").slice(0, 80)}-deliverables.zip"`, "X-Content-Type-Options": "nosniff" } });
}
