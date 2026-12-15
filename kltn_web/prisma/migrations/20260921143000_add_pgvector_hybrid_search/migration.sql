-- Prisma does not natively manage pgvector/tsvector fields. Keep this migration
-- explicit so both the extension and indexes are reproducible in every environment.
CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE "ai_knowledge_chunks"
ADD COLUMN "search_text" TEXT NOT NULL DEFAULT '',
ADD COLUMN "search_vector" tsvector GENERATED ALWAYS AS (
  to_tsvector('simple', "search_text")
) STORED,
ADD COLUMN "embedding_vector" vector(768);

CREATE INDEX "ai_knowledge_chunks_search_vector_idx"
ON "ai_knowledge_chunks" USING GIN ("search_vector");

CREATE INDEX "ai_knowledge_chunks_embedding_vector_idx"
ON "ai_knowledge_chunks" USING hnsw ("embedding_vector" vector_cosine_ops)
WHERE "embedding_vector" IS NOT NULL;
