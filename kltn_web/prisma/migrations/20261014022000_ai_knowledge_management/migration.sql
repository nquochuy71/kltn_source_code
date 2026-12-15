-- CreateEnum
CREATE TYPE "AiKnowledgeStatus" AS ENUM ('DRAFT', 'INDEXING', 'PUBLISHED', 'ARCHIVED', 'FAILED');

-- AlterTable
ALTER TABLE "ai_knowledge_documents" ADD COLUMN     "contentHash" TEXT,
ADD COLUMN     "contentText" TEXT,
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "effectiveFrom" TIMESTAMP(3),
ADD COLUMN     "effectiveTo" TIMESTAMP(3),
ADD COLUMN     "extractionWarnings" JSONB,
ADD COLUMN     "fileHash" TEXT,
ADD COLUMN     "publishedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" TEXT,
ADD COLUMN     "seriesId" TEXT,
ADD COLUMN     "sourceFileName" TEXT,
ADD COLUMN     "sourceFileSize" INTEGER,
ADD COLUMN     "status" "AiKnowledgeStatus" NOT NULL DEFAULT 'PUBLISHED',
ADD COLUMN     "supersedesId" TEXT,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateIndex
CREATE UNIQUE INDEX "ai_knowledge_documents_contentHash_key" ON "ai_knowledge_documents"("contentHash");

-- CreateIndex
CREATE INDEX "ai_knowledge_documents_status_updatedAt_idx" ON "ai_knowledge_documents"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "ai_knowledge_documents_fileHash_idx" ON "ai_knowledge_documents"("fileHash");

-- CreateIndex
CREATE INDEX "ai_knowledge_documents_seriesId_idx" ON "ai_knowledge_documents"("seriesId");

-- CreateIndex
CREATE UNIQUE INDEX "ai_knowledge_documents_seriesId_version_key" ON "ai_knowledge_documents"("seriesId", "version");
