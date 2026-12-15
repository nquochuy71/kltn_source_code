-- CreateTable
CREATE TABLE "ai_operational_briefings" (
    "id" TEXT NOT NULL,
    "scanRunId" TEXT NOT NULL,
    "viewerUserId" TEXT NOT NULL,
    "snapshotHash" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "headline" TEXT NOT NULL,
    "overview" TEXT NOT NULL,
    "decisions" JSONB NOT NULL,
    "signals" JSONB NOT NULL,
    "factSummary" JSONB NOT NULL,
    "provider" TEXT,
    "model" TEXT,
    "fallbackFromProvider" TEXT,
    "fallbackFromModel" TEXT,
    "fallbackReason" TEXT,
    "analyzedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_operational_briefings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_operational_briefings_viewerUserId_analyzedAt_idx" ON "ai_operational_briefings"("viewerUserId", "analyzedAt");

-- CreateIndex
CREATE INDEX "ai_operational_briefings_scanRunId_idx" ON "ai_operational_briefings"("scanRunId");

-- CreateIndex
CREATE UNIQUE INDEX "ai_operational_briefings_scanRunId_viewerUserId_snapshotHas_key" ON "ai_operational_briefings"("scanRunId", "viewerUserId", "snapshotHash");

-- AddForeignKey
ALTER TABLE "ai_operational_briefings" ADD CONSTRAINT "ai_operational_briefings_scanRunId_fkey" FOREIGN KEY ("scanRunId") REFERENCES "cron_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_operational_briefings" ADD CONSTRAINT "ai_operational_briefings_viewerUserId_fkey" FOREIGN KEY ("viewerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
