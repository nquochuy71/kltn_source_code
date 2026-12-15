-- CreateEnum
CREATE TYPE "AiRequestStatus" AS ENUM ('PROCESSING', 'COMPLETED', 'FAILED', 'REJECTED', 'RATE_LIMITED');

-- CreateTable
CREATE TABLE "ai_usage_records" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conversationId" TEXT,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "status" "AiRequestStatus" NOT NULL DEFAULT 'PROCESSING',
    "domain" TEXT,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "totalTokens" INTEGER NOT NULL DEFAULT 0,
    "estimatedCostMicros" INTEGER NOT NULL DEFAULT 0,
    "latencyMs" INTEGER NOT NULL DEFAULT 0,
    "toolCallCount" INTEGER NOT NULL DEFAULT 0,
    "errorCode" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_user_quotas" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "requestsPerMinute" INTEGER NOT NULL DEFAULT 20,
    "requestsPerDay" INTEGER NOT NULL DEFAULT 500,
    "monthlyTokenLimit" INTEGER NOT NULL DEFAULT 1000000,
    "monthlyCostLimitMicros" INTEGER NOT NULL DEFAULT 20000000,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_user_quotas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_usage_records_requestId_key" ON "ai_usage_records"("requestId");

-- CreateIndex
CREATE INDEX "ai_usage_records_userId_createdAt_idx" ON "ai_usage_records"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "ai_usage_records_status_createdAt_idx" ON "ai_usage_records"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ai_usage_records_provider_model_createdAt_idx" ON "ai_usage_records"("provider", "model", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ai_user_quotas_userId_key" ON "ai_user_quotas"("userId");

-- AddForeignKey
ALTER TABLE "ai_usage_records" ADD CONSTRAINT "ai_usage_records_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_user_quotas" ADD CONSTRAINT "ai_user_quotas_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
