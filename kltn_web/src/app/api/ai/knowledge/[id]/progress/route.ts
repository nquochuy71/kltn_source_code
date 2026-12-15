import { NextResponse } from "next/server";
import { knowledgeRouteUser, knowledgeRouteError } from "@/modules/ai/knowledge-management-http";
import { prisma } from "@/lib/db";
import { NotFoundError } from "@/lib/errors";
import { KnowledgeIdSchema } from "@/modules/ai/knowledge-management-schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await knowledgeRouteUser();
    const id = KnowledgeIdSchema.parse((await context.params).id);
    const document = await prisma.aiKnowledgeDocument.findUnique({ where: { id }, select: {
      status: true, _count: { select: { chunks: true } }, ingestion: { select: {
        id: true, status: true, totalPages: true, errorMessage: true, indexCursor: true, updatedAt: true,
        pages: { select: { pageNumber: true, status: true, method: true, confidence: true, warnings: true, errorMessage: true }, orderBy: { pageNumber: "asc" } },
      } },
    } });
    if (!document?.ingestion) throw new NotFoundError("Không có tiến độ PDF cho tài liệu này.");
    return NextResponse.json({ success: true, data: { ingestion: document.ingestion, documentStatus: document.status, chunkCount: document._count.chunks } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return knowledgeRouteError(error); }
}
