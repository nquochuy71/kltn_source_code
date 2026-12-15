import { NextResponse } from "next/server";
import { getManagedKnowledge } from "@/modules/ai/knowledge-management";
import { saveManagedKnowledge } from "@/modules/ai/knowledge-save";
import { knowledgeRouteError, knowledgeRouteUser, readKnowledgeJson } from "@/modules/ai/knowledge-management-http";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const userId = await knowledgeRouteUser();
    return NextResponse.json({ success: true, data: await getManagedKnowledge(userId, (await context.params).id) });
  } catch (error) { return knowledgeRouteError(error); }
}
export async function PATCH(request: Request, context: Context) {
  try {
    const userId = await knowledgeRouteUser(request);
    return NextResponse.json({ success: true, data: await saveManagedKnowledge(userId, await readKnowledgeJson(request), { documentId: (await context.params).id, signal: request.signal }) });
  } catch (error) { return knowledgeRouteError(error); }
}
