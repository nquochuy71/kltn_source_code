-- DropForeignKey
ALTER TABLE "ai_operational_insights" DROP CONSTRAINT "ai_operational_insights_taskId_fkey";

-- DropForeignKey
ALTER TABLE "ai_operational_briefings" DROP CONSTRAINT "ai_operational_briefings_scanRunId_fkey";

-- DropForeignKey
ALTER TABLE "ai_operational_briefings" DROP CONSTRAINT "ai_operational_briefings_viewerUserId_fkey";

-- DropTable
DROP TABLE "ai_operational_insights";

-- DropTable
DROP TABLE "ai_operational_briefings";

-- DropEnum
DROP TYPE "AiOperationalInsightType";

-- DropEnum
DROP TYPE "AiOperationalInsightSeverity";

-- DropEnum
DROP TYPE "AiOperationalInsightStatus";

-- DropEnum
DROP TYPE "AiOperationalResolutionMode";
