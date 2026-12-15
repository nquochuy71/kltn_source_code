-- CreateEnum
CREATE TYPE "AiOperationalInsightType" AS ENUM ('DEADLINE_RISK', 'MISSING_DOCUMENTS', 'STUCK_TASK', 'REPEATED_REVERT');

-- CreateEnum
CREATE TYPE "AiOperationalInsightSeverity" AS ENUM ('CRITICAL', 'HIGH', 'MEDIUM');

-- CreateEnum
CREATE TYPE "AiOperationalInsightStatus" AS ENUM ('NEW', 'ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED');

-- CreateTable
CREATE TABLE "ai_operational_insights" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "type" "AiOperationalInsightType" NOT NULL,
    "severity" "AiOperationalInsightSeverity" NOT NULL,
    "status" "AiOperationalInsightStatus" NOT NULL DEFAULT 'NEW',
    "title" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "recommendation" TEXT NOT NULL,
    "evidence" JSONB,
    "firstDetectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastDetectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "occurrenceCount" INTEGER NOT NULL DEFAULT 1,
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedById" TEXT,
    "handlingStartedAt" TIMESTAMP(3),
    "handlingById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_operational_insights_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_operational_insights_status_severity_lastDetectedAt_idx" ON "ai_operational_insights"("status", "severity", "lastDetectedAt");

-- CreateIndex
CREATE INDEX "ai_operational_insights_taskId_status_idx" ON "ai_operational_insights"("taskId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ai_operational_insights_taskId_type_key" ON "ai_operational_insights"("taskId", "type");

-- AddForeignKey
ALTER TABLE "ai_operational_insights" ADD CONSTRAINT "ai_operational_insights_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
