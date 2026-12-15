-- AlterTable
ALTER TABLE "ai_messages" ADD COLUMN     "groundedData" JSONB;

-- CreateTable
CREATE TABLE "ai_export_files" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_export_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_export_files_storageKey_key" ON "ai_export_files"("storageKey");

-- CreateIndex
CREATE INDEX "ai_export_files_userId_createdAt_idx" ON "ai_export_files"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "ai_export_files_conversationId_createdAt_idx" ON "ai_export_files"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "ai_export_files_requestId_idx" ON "ai_export_files"("requestId");

-- AddForeignKey
ALTER TABLE "ai_export_files" ADD CONSTRAINT "ai_export_files_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_export_files" ADD CONSTRAINT "ai_export_files_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "ai_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
