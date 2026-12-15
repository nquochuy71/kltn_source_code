import { knowledgeRouteUser, knowledgeRouteError } from "@/modules/ai/knowledge-management-http";
import { prisma } from "@/lib/db";
import { NotFoundError } from "@/lib/errors";
import { loadKnowledgeSource } from "@/modules/ai/knowledge-source";
import { KnowledgeIdSchema } from "@/modules/ai/knowledge-management-schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await knowledgeRouteUser();
    const id = KnowledgeIdSchema.parse((await context.params).id);
    const source = await prisma.aiKnowledgeIngestion.findUnique({ where: { documentId: id }, include: { document: { select: { sourceFileName: true } } } });
    if (!source) throw new NotFoundError("Tài liệu này chưa lưu tệp gốc.");
    const buffer = await loadKnowledgeSource(source, request.signal);
    return new Response(new Uint8Array(buffer), { headers: { "Content-Type": "application/pdf", "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff", "Content-Disposition": `attachment; filename="source.pdf"; filename*=UTF-8''${encodeURIComponent(source.document.sourceFileName ?? "source.pdf").replace(/'/g, "%27")}` } });
  } catch (error) { return knowledgeRouteError(error); }
}
