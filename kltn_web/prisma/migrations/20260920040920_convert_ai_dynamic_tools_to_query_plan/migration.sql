-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AiMutationResource" ADD VALUE 'DYNAMIC_TOOL';
ALTER TYPE "AiMutationResource" ADD VALUE 'DASHBOARD';

-- AlterTable
ALTER TABLE "ai_dynamic_tools" ADD COLUMN     "queryPlanTemplate" JSONB,
ALTER COLUMN "sqlTemplate" DROP NOT NULL;
