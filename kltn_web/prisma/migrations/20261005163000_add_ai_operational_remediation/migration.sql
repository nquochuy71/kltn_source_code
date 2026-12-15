-- CreateEnum
CREATE TYPE "AiOperationalResolutionMode" AS ENUM ('VERIFIED', 'ACCEPTED_RISK');

-- AlterTable
ALTER TABLE "ai_operational_insights"
ADD COLUMN "remediationAction" TEXT,
ADD COLUMN "remediationDueAt" TIMESTAMP(3),
ADD COLUMN "remediationNote" TEXT,
ADD COLUMN "resolutionMode" "AiOperationalResolutionMode",
ADD COLUMN "resolutionNote" TEXT;
