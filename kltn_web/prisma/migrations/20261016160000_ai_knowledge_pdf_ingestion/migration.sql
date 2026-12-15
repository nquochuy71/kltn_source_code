-- CreateTable
CREATE TABLE "ai_knowledge_ingestions" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "storageDriver" TEXT NOT NULL,
    "sourceHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "totalPages" INTEGER,
    "errorMessage" TEXT,
    "leaseToken" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "nextRunAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "embeddingProviders" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "publishingActorId" TEXT,
    "indexCursor" INTEGER NOT NULL DEFAULT 0,
    "chunksPrepared" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_knowledge_ingestions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_knowledge_pages" (
    "id" TEXT NOT NULL,
    "ingestionId" TEXT NOT NULL,
    "pageNumber" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "method" TEXT,
    "content" TEXT NOT NULL DEFAULT '',
    "confidence" DOUBLE PRECISION,
    "warnings" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "errorMessage" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_knowledge_pages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_knowledge_ingestions_documentId_key" ON "ai_knowledge_ingestions"("documentId");

-- CreateIndex
CREATE INDEX "ai_knowledge_ingestions_status_nextRunAt_leaseUntil_idx" ON "ai_knowledge_ingestions"("status", "nextRunAt", "leaseUntil");

-- CreateIndex
CREATE INDEX "ai_knowledge_pages_ingestionId_status_pageNumber_idx" ON "ai_knowledge_pages"("ingestionId", "status", "pageNumber");

-- CreateIndex
CREATE UNIQUE INDEX "ai_knowledge_pages_ingestionId_pageNumber_key" ON "ai_knowledge_pages"("ingestionId", "pageNumber");

-- AddForeignKey
ALTER TABLE "ai_knowledge_ingestions" ADD CONSTRAINT "ai_knowledge_ingestions_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ai_knowledge_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_knowledge_pages" ADD CONSTRAINT "ai_knowledge_pages_ingestionId_fkey" FOREIGN KEY ("ingestionId") REFERENCES "ai_knowledge_ingestions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
