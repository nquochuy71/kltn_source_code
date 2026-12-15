import { Prisma, type PrismaClient } from "@prisma/client";
import { RAG_EMBEDDING_DIMENSIONS } from "./embedding";
import { normalizeAiText } from "./scope-policy";

type VectorWriteClient = PrismaClient | Prisma.TransactionClient;

export function buildKnowledgeSearchText(title: string, content: string): string {
  return normalizeAiText(`${title} ${content}`);
}

export function toPgVectorLiteral(embedding: number[]): string {
  if (
    embedding.length !== RAG_EMBEDDING_DIMENSIONS
    || embedding.some((value) => !Number.isFinite(value))
  ) {
    throw new Error(`Vector phải có đúng ${RAG_EMBEDDING_DIMENSIONS} phần tử hữu hạn.`);
  }

  return `[${embedding.join(",")}]`;
}

export async function writeKnowledgeEmbeddingRecordVector(
  client: VectorWriteClient,
  embeddingId: string,
  embedding: number[],
): Promise<void> {
  const vector = toPgVectorLiteral(embedding);
  await client.$executeRaw(
    Prisma.sql`
      UPDATE "ai_knowledge_embeddings"
      SET "embedding_vector" = ${vector}::vector
      WHERE "id" = ${embeddingId}
    `,
  );
}
