-- CreateEnum
CREATE TYPE "AiMutationResource" AS ENUM ('CUSTOMER', 'TASK');

-- CreateEnum
CREATE TYPE "AiMutationAction" AS ENUM ('CREATE', 'UPDATE', 'DELETE');

-- CreateEnum
CREATE TYPE "AiMutationStatus" AS ENUM ('PENDING', 'CONFIRMED', 'CANCELLED', 'EXPIRED');

-- AlterTable
ALTER TABLE "ai_messages" ADD COLUMN     "confirmations" JSONB;

-- CreateTable
CREATE TABLE "ai_mutation_confirmations" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "resource" "AiMutationResource" NOT NULL,
    "action" "AiMutationAction" NOT NULL,
    "targetId" TEXT,
    "payload" JSONB NOT NULL,
    "summary" TEXT NOT NULL,
    "status" "AiMutationStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_mutation_confirmations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_mutation_confirmations_userId_status_expiresAt_idx" ON "ai_mutation_confirmations"("userId", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "ai_mutation_confirmations_conversationId_createdAt_idx" ON "ai_mutation_confirmations"("conversationId", "createdAt");

-- AddForeignKey
ALTER TABLE "ai_mutation_confirmations" ADD CONSTRAINT "ai_mutation_confirmations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_mutation_confirmations" ADD CONSTRAINT "ai_mutation_confirmations_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "ai_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
