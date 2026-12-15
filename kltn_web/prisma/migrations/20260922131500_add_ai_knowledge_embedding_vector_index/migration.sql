-- Prisma cannot express pgvector HNSW indexes in schema.prisma.
-- Keep the index explicit so vector retrieval remains scalable per embedding profile.
CREATE INDEX "ai_knowledge_embeddings_embedding_vector_idx"
ON "ai_knowledge_embeddings" USING hnsw ("embedding_vector" vector_cosine_ops)
WHERE "embedding_vector" IS NOT NULL;
