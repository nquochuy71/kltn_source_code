import { NextResponse } from "next/server";
import { ValidationError } from "@/lib/errors";
import { deleteManagedKnowledge, listManagedKnowledge } from "@/modules/ai/knowledge-management";
import { saveManagedKnowledge } from "@/modules/ai/knowledge-save";
import { knowledgeRouteError, knowledgeRouteUser, readKnowledgeJson } from "@/modules/ai/knowledge-management-http";
import { readAiDocumentForm } from "@/modules/ai/document-upload";
import { KNOWLEDGE_MAX_BYTES } from "@/modules/ai/knowledge-ingestion-schema";

export const runtime = "nodejs";
export const maxDuration = 480;

export async function GET(request: Request) {
  try {
    const userId = await knowledgeRouteUser();
    const url = new URL(request.url);
    const data = await listManagedKnowledge(userId, Object.fromEntries(url.searchParams));
    return NextResponse.json({ success: true, data });
  } catch (error) { return knowledgeRouteError(error); }
}
export async function DELETE(request: Request) {
  try {
    const userId = await knowledgeRouteUser(request);
    const data = await deleteManagedKnowledge(userId, await readKnowledgeJson(request), request.signal);
    return NextResponse.json({ success: true, data });
  } catch (error) { return knowledgeRouteError(error); }
}
export async function POST(request: Request) {
  try {
    const userId = await knowledgeRouteUser(request);
    const form = await readAiDocumentForm(request, KNOWLEDGE_MAX_BYTES);
    const files = form.getAll("file");
    if (files.length > 1 || files.some((file) => !(file instanceof File))) throw new ValidationError("Chọn đúng một tệp.", { file: "Chỉ gửi một tệp mỗi lần." });
    const fields: Record<string, unknown> = {};
    for (const [key, value] of form.entries()) {
      if (key === "file") continue;
      if (typeof value !== "string" || form.getAll(key).length > 1) throw new ValidationError("Thông tin tài liệu không hợp lệ.");
      if (key === "supersedesId") { if (value) fields[key] = value; }
      else fields[key] = value;
    }
    const data = await saveManagedKnowledge(userId, fields, { file: files[0] as File | undefined, signal: request.signal });
    return NextResponse.json({ success: true, data }, { status: 201 });
  } catch (error) { return knowledgeRouteError(error); }
}
