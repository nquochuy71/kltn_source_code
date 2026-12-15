import type { AiKnowledgeStatus, PrismaClient } from "@prisma/client";
import { AppError } from "@/lib/errors";
import { throwIfAiCancelled } from "./cancellation";
import { prisma } from "@/lib/db";
import { chunkKnowledgeText, type ChunkTextOptions } from "./chunking";
import {
  generateRagEmbedding,
  resolveActiveEmbeddingProvider,
  type EmbeddingProvider,
} from "./embedding";
import {
  buildKnowledgeSearchText,
  writeKnowledgeEmbeddingRecordVector,
} from "./vector-store";

export type UpsertKnowledgeDocumentInput = {
  id?: string;
  title: string;
  sourceUrl?: string;
  description?: string;
  content: string | string[];
  chunking?: ChunkTextOptions;
};

export type KnowledgeEmbeddingBackfillResult = {
  chunkCount: number;
  embeddingCount: number;
  providers: EmbeddingProvider[];
};

function uniqueProviders(providers: EmbeddingProvider[]): EmbeddingProvider[] {
  return Array.from(new Set(providers));
}

async function writeChunkEmbedding(
  database: PrismaClient,
  chunk: { id: string; content: string },
  provider: EmbeddingProvider,
  signal?: AbortSignal,
): Promise<void> {
  throwIfAiCancelled(signal);
  const generated = await generateRagEmbedding(chunk.content, { provider, purpose: "document", signal });
  throwIfAiCancelled(signal);
  await database.$transaction(async (tx) => {
    throwIfAiCancelled(signal);
    const record = await tx.aiKnowledgeEmbedding.upsert({
      where: {
        chunkId_provider_model: {
          chunkId: chunk.id,
          provider: generated.provider,
          model: generated.model,
        },
      },
      create: {
        chunkId: chunk.id,
        provider: generated.provider,
        model: generated.model,
        dimensions: generated.embedding.length,
        embedding: generated.embedding,
      },
      update: {
        dimensions: generated.embedding.length,
        embedding: generated.embedding,
      },
      select: { id: true },
    });
    await writeKnowledgeEmbeddingRecordVector(tx, record.id, generated.embedding);
    throwIfAiCancelled(signal);
  });
}

/**
 * Tạo hoặc cập nhật vector cho các profile được yêu cầu mà không xóa vector
 * của profile khác. Nhờ đó Cloud và Local có thể chuyển đổi tức thời.
 */
export async function backfillKnowledgeEmbeddings(
  database: PrismaClient = prisma,
  providers: EmbeddingProvider[],
  chunkIds?: string[],
  options?: { signal?: AbortSignal },
): Promise<KnowledgeEmbeddingBackfillResult> {
  throwIfAiCancelled(options?.signal);
  const selectedProviders = uniqueProviders(providers);
  if (selectedProviders.length === 0) {
    return { chunkCount: 0, embeddingCount: 0, providers: [] };
  }

  const chunks = await database.aiKnowledgeChunk.findMany({
    where: chunkIds ? { id: { in: chunkIds } } : undefined,
    select: { id: true, content: true },
    orderBy: [{ documentId: "asc" }, { chunkIndex: "asc" }],
  });

  let embeddingCount = 0;
  for (const chunk of chunks) {
    for (const provider of selectedProviders) {
      await writeChunkEmbedding(database, chunk, provider, options?.signal);
      embeddingCount += 1;
    }
  }

  return {
    chunkCount: chunks.length,
    embeddingCount,
    providers: selectedProviders,
  };
}

export async function upsertKnowledgeDocument(
  input: UpsertKnowledgeDocumentInput,
  database: PrismaClient = prisma,
  options?: { embeddingProviders?: EmbeddingProvider[]; requireStatus?: AiKnowledgeStatus; signal?: AbortSignal; prepareOnly?: boolean },
) {
  throwIfAiCancelled(options?.signal);
  const sourceContents = Array.isArray(input.content) ? input.content : [input.content];
  const chunks = sourceContents.flatMap((content) => {
    const page = Array.isArray(input.content) ? /^\[Trang (\d+)\]\n/.exec(content) : null;
    return chunkKnowledgeText(page ? content.slice(page[0].length) : content, input.chunking)
      .map((chunk) => ({ ...chunk, ...(page ? { pageNumber: Number(page[1]), content: `[Trang ${page[1]}]\n${chunk.content}` } : {}) }));
  });
  if (chunks.length === 0) throw new Error("Tài liệu không có nội dung để lập chỉ mục.");
  const preparedChunks: Array<{
    chunkIndex: number;
    content: string;
    metadata: { startOffset: number; endOffset: number; pageNumber?: number };
    searchText: string;
  }> = chunks.map((chunk, chunkIndex) => ({
      chunkIndex,
      content: chunk.content,
      metadata: { startOffset: chunk.startOffset, endOffset: chunk.endOffset, ...("pageNumber" in chunk ? { pageNumber: chunk.pageNumber as number } : {}) },
      searchText: buildKnowledgeSearchText(input.title, chunk.content),
  }));

  const document = await database.$transaction(async (tx) => {
    throwIfAiCancelled(options?.signal);
    if (options?.requireStatus) {
      if (!input.id) throw new AppError("KNOWLEDGE_INDEX_CONFLICT", "Phải lưu bản nháp trước khi lập chỉ mục.", 409);
      // Conditional row update locks the current revision before writing chunks.
      const active = await tx.aiKnowledgeDocument.updateMany({ where: { id: input.id, status: options.requireStatus }, data: { updatedAt: new Date() } });
      if (active.count !== 1) throw new AppError("KNOWLEDGE_INDEX_CONFLICT", "Tài liệu đã đổi trạng thái; nội dung không được lập chỉ mục lại.", 409);
    }
    const savedDocument = input.id
      ? await tx.aiKnowledgeDocument.update({
          where: { id: input.id },
          data: {
            title: input.title,
            sourceUrl: input.sourceUrl,
            description: input.description,
          },
        })
      : await tx.aiKnowledgeDocument.create({
          data: {
            title: input.title,
            sourceUrl: input.sourceUrl,
            description: input.description,
          },
        });

    const existingChunks = await tx.aiKnowledgeChunk.findMany({
      where: { documentId: savedDocument.id },
      select: { id: true, chunkIndex: true, content: true },
    });
    const existingByIndex = new Map(existingChunks.map((chunk) => [chunk.chunkIndex, chunk]));

    await tx.aiKnowledgeChunk.deleteMany({
      where: {
        documentId: savedDocument.id,
        chunkIndex: { gte: preparedChunks.length },
      },
    });

    const savedChunkIds: string[] = [];
    for (const chunk of preparedChunks) {
      throwIfAiCancelled(options?.signal);
      const existing = existingByIndex.get(chunk.chunkIndex);
      if (existing && existing.content !== chunk.content) {
        await tx.aiKnowledgeEmbedding.deleteMany({ where: { chunkId: existing.id } });
      }

      const savedChunk = await tx.aiKnowledgeChunk.upsert({
        where: {
          documentId_chunkIndex: {
            documentId: savedDocument.id,
            chunkIndex: chunk.chunkIndex,
          },
        },
        create: {
          ...chunk,
          documentId: savedDocument.id,
          embedding: [],
        },
        update: {
          content: chunk.content,
          metadata: chunk.metadata,
          searchText: chunk.searchText,
        },
        select: { id: true },
      });
      savedChunkIds.push(savedChunk.id);
    }
    return { id: savedDocument.id, chunkIds: savedChunkIds };
  }, { timeout: 60_000 });

  if (options?.prepareOnly) return { documentId: document.id, chunkCount: preparedChunks.length };
  const providers = options?.embeddingProviders?.length
    ? uniqueProviders(options.embeddingProviders)
    : [await resolveActiveEmbeddingProvider()];
  await backfillKnowledgeEmbeddings(database, providers, document.chunkIds, { signal: options?.signal });
  throwIfAiCancelled(options?.signal);

  return { documentId: document.id, chunkCount: preparedChunks.length };
}
