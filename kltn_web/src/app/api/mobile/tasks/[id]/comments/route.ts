import { z } from "zod";
import { prisma } from "@/lib/db";
import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { addTaskComment, getTaskDetailFull } from "@/modules/ops/service";
import { withTask } from "../request";

export const OPTIONS = mobileOptions;
type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  return withTask(request, (await params).id, "read", async (actor, id) => {
    await getTaskDetailFull(actor, id);
    const items = await prisma.taskComment.findMany({ where: { taskId: id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50,
      select: { id: true, body: true, createdAt: true, user: { select: { id: true, name: true } } } });
    return mobileSuccess(items.reverse());
  });
}
export async function POST(request: Request, { params }: Context) {
  return withTask(request, (await params).id, "work", async (actor, id) => {
    const { body } = z.object({ body: z.string().trim().min(1).max(4000) }).parse(await request.json());
    await addTaskComment(actor, id, body);
    return mobileSuccess({ id }, "Đã gửi bình luận.", 201);
  });
}
