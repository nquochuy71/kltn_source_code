import { NextResponse } from "next/server";
import { knowledgeRouteUser, knowledgeRouteError, readKnowledgeJson } from "@/modules/ai/knowledge-management-http";
import { actOnKnowledgePage, getKnowledgePage } from "@/modules/ai/knowledge-ingestion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await knowledgeRouteUser();
    return NextResponse.json({ success: true, data: await getKnowledgePage(userId, (await context.params).id, new URL(request.url).searchParams.get("page")) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return knowledgeRouteError(error); }
}
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await knowledgeRouteUser(request);
    return NextResponse.json({ success: true, data: await actOnKnowledgePage(userId, (await context.params).id, await readKnowledgeJson(request)) });
  } catch (error) { return knowledgeRouteError(error); }
}
