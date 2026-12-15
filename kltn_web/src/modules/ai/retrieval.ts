import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { generateRagEmbedding, type EmbeddingProvider } from "./embedding";
import type { AiAccessContext } from "./permissions";
import type { AiDomain, AiSource } from "./schema";
import { normalizeAiText } from "./scope-policy";
import { toPgVectorLiteral } from "./vector-store";
import { knowledgeSourceType, preferPrimaryKnowledge } from "./knowledge-provenance";

export type KnowledgeChunk = {
  id: string;
  content: string;
  source: AiSource;
  score?: number;
};

export type KnowledgeSearchInput = {
  query: string;
  access: AiAccessContext;
  limit: number;
  domains?: readonly AiDomain[];
  /** Explicit document scope is intersected with indexing readiness. */
  documentIds?: readonly string[];
  embeddingProvider?: EmbeddingProvider;
};

export interface KnowledgeRetriever {
  search(input: KnowledgeSearchInput): Promise<KnowledgeChunk[]>;
}

type RankedKnowledgeChunk = KnowledgeChunk & {
  documentId: string;
  chunkIndex: number;
};

export type DatabaseCandidate = {
  id: string;
  documentId: string;
  chunkIndex: number;
  content: string;
  title: string;
  sourceUrl: string | null;
  rankScore: number;
  metadata?: unknown;
  sourceFileName?: string | null;
  createdById?: string | null;
};

function sharedTerms(left: string, right: string): number {
  const leftTerms = new Set(normalizeAiText(left).split(/\s+/).filter((term) => term.length > 2));
  const rightTerms = new Set(normalizeAiText(right).split(/\s+/).filter((term) => term.length > 2));
  if (!leftTerms.size || !rightTerms.size) return 0;
  let matches = 0;
  for (const term of leftTerms) if (rightTerms.has(term)) matches += 1;
  return matches / Math.max(leftTerms.size, rightTerms.size);
}

/** Rerank theo MMR để ưu tiên liên quan nhưng tránh trả nhiều đoạn gần như trùng nhau. */
export function rerankKnowledgeChunks(
  candidates: RankedKnowledgeChunk[],
  limit: number,
): RankedKnowledgeChunk[] {
  const remaining = [...candidates];
  const selected: RankedKnowledgeChunk[] = [];
  while (remaining.length > 0 && selected.length < limit) {
    let bestIndex = 0;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < remaining.length; index++) {
      const candidate = remaining[index];
      if (!candidate) continue;
      const duplicatePenalty = selected.reduce((highest, current) => {
        const sameDocumentPenalty = current.documentId === candidate.documentId ? 0.12 : 0;
        return Math.max(highest, sharedTerms(current.content, candidate.content) * 0.25 + sameDocumentPenalty);
      }, 0);
      const rerankScore = (candidate.score ?? 0) - duplicatePenalty;
      if (rerankScore > bestScore) {
        bestScore = rerankScore;
        bestIndex = index;
      }
    }
    const [best] = remaining.splice(bestIndex, 1);
    if (best) selected.push(best);
  }
  return selected;
}

/** Only completely indexed documents may be used as shared knowledge. */
export function buildReadyKnowledgeSql(): Prisma.Sql {
  return Prisma.sql`d."status" = 'PUBLISHED'::"AiKnowledgeStatus"`;
}

function mapCandidate(row: DatabaseCandidate, score: number): RankedKnowledgeChunk {
  const page = row.metadata && typeof row.metadata === "object"
    ? (row.metadata as { pageNumber?: unknown }).pageNumber : undefined;
  return {
    id: row.id,
    documentId: row.documentId,
    chunkIndex: row.chunkIndex,
    content: row.content,
    score,
    source: {
      title: `${row.title} (Mục ${row.chunkIndex + 1})`,
      kind: "knowledge",
      reference: row.sourceUrl ?? `doc-${row.documentId}`,
      documentId: row.documentId,
      chunkId: row.id,
      sourceType: knowledgeSourceType(row),
      ...(typeof page === "number" && Number.isInteger(page) && page > 0 ? { pageNumber: page } : {}),
    },
  };
}

/** Hợp nhất hai danh sách đã xếp hạng; mỗi nguồn được chuẩn hóa trước khi gán trọng số. */
export function fuseHybridCandidates(
  keywordRows: DatabaseCandidate[],
  vectorRows: DatabaseCandidate[],
): RankedKnowledgeChunk[] {
  const fused = new Map<string, { row: DatabaseCandidate; score: number }>();
  const keywordMax = Math.max(0, ...keywordRows.map((row) => Number(row.rankScore)));

  const addKeywordRows = (rows: DatabaseCandidate[], max: number) => {
    if (max <= 0) return;
    for (const row of rows) {
      const normalized = Math.max(0, Number(row.rankScore)) / max;
      const current = fused.get(row.id) ?? { row, score: 0 };
      current.score += normalized * 0.35;
      fused.set(row.id, current);
    }
  };

  const addVectorRows = (rows: DatabaseCandidate[]) => {
    for (const row of rows) {
      // Cosine similarity đã nằm trên thang tuyệt đối 0..1. Không chuẩn hóa
      // theo ứng viên tốt nhất vì một tập kết quả rất yếu cũng sẽ thành 1.0.
      const similarity = Math.min(1, Math.max(0, Number(row.rankScore)));
      const current = fused.get(row.id) ?? { row, score: 0 };
      current.score += similarity * 0.65;
      fused.set(row.id, current);
    }
  };

  addKeywordRows(keywordRows, keywordMax);
  addVectorRows(vectorRows);

  return Array.from(fused.values())
    .map(({ row, score }) => mapCandidate(row, score))
    .sort((left, right) => (right.score ?? 0) - (left.score ?? 0));
}

/** PostgreSQL hybrid retrieval: FTS + pgvector, sau đó MMR ở lớp ứng dụng. */
export class DatabaseKnowledgeRetriever implements KnowledgeRetriever {
  private readonly minSimilarity: number;

  constructor(options?: { minSimilarity?: number }) {
    this.minSimilarity = options?.minSimilarity ?? 0.20;
  }

  async search(input: KnowledgeSearchInput): Promise<KnowledgeChunk[]> {
    if (!input.access.allowedDomains.has("knowledge")) return [];
    if (input.documentIds && input.documentIds.length === 0) return [];

    const normalizedQuery = normalizeAiText(input.query);
    if (!normalizedQuery) return [];

    const documentScope = input.documentIds
      ? Prisma.sql`d."id" IN (${Prisma.join([...new Set(input.documentIds)])})` : Prisma.sql`TRUE`;
    const published = buildReadyKnowledgeSql();
    const candidateLimit = Math.min(200, Math.max(40, input.limit * 8));

    const keywordRows = await prisma.$queryRaw<DatabaseCandidate[]>(Prisma.sql`
        WITH search_query AS (
          SELECT websearch_to_tsquery('simple', ${normalizedQuery}) AS value
        )
        SELECT
          c."id",
          c."documentId" AS "documentId",
          c."chunkIndex" AS "chunkIndex",
          c."content",
          c."metadata",
          d."title",
          d."sourceUrl" AS "sourceUrl",
          d."sourceFileName", d."createdById",
          ts_rank_cd(c."search_vector", search_query.value)::double precision AS "rankScore"
        FROM "ai_knowledge_chunks" c
        INNER JOIN "ai_knowledge_documents" d ON d."id" = c."documentId"
        CROSS JOIN search_query
        WHERE ${published}
          AND ${documentScope}
          AND c."search_vector" @@ search_query.value
        ORDER BY "rankScore" DESC
        LIMIT ${candidateLimit}
      `);

    let vectorRows: DatabaseCandidate[] = [];
    let queriedLocalProfile = false;
    try {
      const queryEmbedding = await generateRagEmbedding(input.query, {
        purpose: "query",
        provider: input.embeddingProvider,
      });
      const vector = toPgVectorLiteral(queryEmbedding.embedding);
      queriedLocalProfile = queryEmbedding.provider === "LOCAL";
      vectorRows = await prisma.$queryRaw<DatabaseCandidate[]>(Prisma.sql`
        SELECT
          c."id",
          c."documentId" AS "documentId",
          c."chunkIndex" AS "chunkIndex",
          c."content",
          c."metadata",
          d."title",
          d."sourceUrl" AS "sourceUrl",
          d."sourceFileName", d."createdById",
          GREATEST(0, 1 - (e."embedding_vector" <=> ${vector}::vector))::double precision AS "rankScore"
        FROM "ai_knowledge_chunks" c
        INNER JOIN "ai_knowledge_documents" d ON d."id" = c."documentId"
        INNER JOIN "ai_knowledge_embeddings" e ON e."chunkId" = c."id"
        WHERE ${published}
          AND ${documentScope}
          AND e."embedding_vector" IS NOT NULL
          AND e."provider" = ${queryEmbedding.provider}
          AND e."model" = ${queryEmbedding.model}
        ORDER BY e."embedding_vector" <=> ${vector}::vector
        LIMIT ${candidateLimit}
      `);
    } catch {
      // FTS remains available when the selected embedding provider is temporarily unavailable.
    }

    // UI uploads always include LOCAL. Retain that lexical-vector lane when
    // switching chat providers, even if a semantic embedding model is absent.
    // Search each vector space separately; never compare a cloud query vector
    // to a LOCAL document vector or count the same chunk twice.
    if (!queriedLocalProfile) {
      const local = await generateRagEmbedding(input.query, { purpose: "query", provider: "LOCAL" });
      const vector = toPgVectorLiteral(local.embedding);
      const localRows = await prisma.$queryRaw<DatabaseCandidate[]>(Prisma.sql`
        SELECT c."id", c."documentId" AS "documentId", c."chunkIndex" AS "chunkIndex",
          c."content", c."metadata", d."title", d."sourceUrl" AS "sourceUrl", d."sourceFileName", d."createdById",
          GREATEST(0, 1 - (e."embedding_vector" <=> ${vector}::vector))::double precision AS "rankScore"
        FROM "ai_knowledge_chunks" c
        INNER JOIN "ai_knowledge_documents" d ON d."id" = c."documentId"
        INNER JOIN "ai_knowledge_embeddings" e ON e."chunkId" = c."id"
        WHERE ${published} AND ${documentScope}
          AND e."embedding_vector" IS NOT NULL
          AND e."provider" = ${local.provider} AND e."model" = ${local.model}
        ORDER BY e."embedding_vector" <=> ${vector}::vector
        LIMIT ${candidateLimit}
      `);
      const localWeight = vectorRows.some((row) => Number(row.rankScore) * 0.65 >= this.minSimilarity) ? 0.6 : 1;
      const unique = new Map(vectorRows.map((row) => [row.id, row]));
      for (const row of localRows) {
        const weighted = { ...row, rankScore: Number(row.rankScore) * localWeight };
        if (weighted.rankScore > Number(unique.get(row.id)?.rankScore ?? -1)) unique.set(row.id, weighted);
      }
      vectorRows = [...unique.values()];
    }

    const candidates = fuseHybridCandidates(keywordRows, vectorRows)
      .filter((item) => (item.score ?? 0) >= this.minSimilarity);
    // Do not pad a relevant uploaded/curated document with unrelated seed
    // summaries just to fill the result limit. Never relax an explicit scope.
    const evidence = input.documentIds ? candidates : preferPrimaryKnowledge(candidates, (item) => item.source);
    return rerankKnowledgeChunks(evidence, input.limit);
  }
}

export const databaseKnowledgeRetriever = new DatabaseKnowledgeRetriever();
