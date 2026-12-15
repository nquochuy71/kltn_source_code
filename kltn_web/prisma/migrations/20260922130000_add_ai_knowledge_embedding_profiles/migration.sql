-- DropIndex
DROP INDEX "ai_knowledge_chunks_documentId_chunkIndex_idx";

-- AlterTable
ALTER TABLE "ai_knowledge_chunks" ALTER COLUMN "embedding" SET DEFAULT ARRAY[]::DOUBLE PRECISION[];

-- CreateTable
CREATE TABLE "ai_knowledge_embeddings" (
    "id" TEXT NOT NULL,
    "chunkId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "dimensions" INTEGER NOT NULL DEFAULT 768,
    "embedding" DOUBLE PRECISION[],
    "embedding_vector" vector(768),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_knowledge_embeddings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_knowledge_embeddings_provider_model_idx" ON "ai_knowledge_embeddings"("provider", "model");

-- CreateIndex
CREATE UNIQUE INDEX "ai_knowledge_embeddings_chunkId_provider_model_key" ON "ai_knowledge_embeddings"("chunkId", "provider", "model");

-- CreateIndex
CREATE UNIQUE INDEX "ai_knowledge_chunks_documentId_chunkIndex_key" ON "ai_knowledge_chunks"("documentId", "chunkIndex");

-- AddForeignKey
ALTER TABLE "ai_knowledge_embeddings" ADD CONSTRAINT "ai_knowledge_embeddings_chunkId_fkey" FOREIGN KEY ("chunkId") REFERENCES "ai_knowledge_chunks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
