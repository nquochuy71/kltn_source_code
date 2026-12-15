import type { PrismaClient } from "@prisma/client";
import { getRagEmbeddingProvider, type EmbeddingProvider } from "./embedding";
import { INITIAL_KNOWLEDGE_DOCUMENTS } from "./knowledge-data";
import { upsertKnowledgeDocument } from "./knowledge-service";

export async function seedAiKnowledge(
  prisma: PrismaClient,
  embeddingProviders: EmbeddingProvider[] = [getRagEmbeddingProvider()],
): Promise<{ documentCount: number; chunkCount: number }> {
  let totalChunks = 0;
  let documentCount = 0;

  for (const docData of INITIAL_KNOWLEDGE_DOCUMENTS) {
    const existingDoc = await prisma.aiKnowledgeDocument.findFirst({
      where: { title: docData.title, createdById: null },
      select: { id: true, status: true },
    });
    // Re-seeding must not reactivate retired sources or overwrite UI uploads.
    if (existingDoc?.status === "ARCHIVED") continue;

    const result = await upsertKnowledgeDocument({
      id: existingDoc?.id,
      title: docData.title,
      sourceUrl: docData.sourceUrl,
      description: docData.description,
      content: docData.chunks,
      chunking: { maxCharacters: 1_200, overlapCharacters: 150 },
    }, prisma, { embeddingProviders });
    totalChunks += result.chunkCount;
    documentCount += 1;
  }

  return {
    documentCount,
    chunkCount: totalChunks,
  };
}
