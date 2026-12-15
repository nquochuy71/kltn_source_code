import { NextResponse } from "next/server";
import { z } from "zod";
import { ValidationError } from "@/lib/errors";
import { archiveManagedKnowledge } from "@/modules/ai/knowledge-management";
import { knowledgeRouteError, knowledgeRouteUser, readKnowledgeJson } from "@/modules/ai/knowledge-management-http";

export const runtime = "nodejs";
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await knowledgeRouteUser(request);
    if (!z.object({}).strict().safeParse(await readKnowledgeJson(request)).success) throw new ValidationError("Thông tin thu hồi tài liệu không hợp lệ.");
    return NextResponse.json({ success: true, data: await archiveManagedKnowledge(userId, (await context.params).id, request.signal) });
  } catch (error) { return knowledgeRouteError(error); }
}
