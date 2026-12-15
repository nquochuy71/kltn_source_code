-- DropForeignKey
ALTER TABLE "customer_services" DROP CONSTRAINT "customer_services_reviewerId_fkey";

-- DropIndex
DROP INDEX "tasks_reviewerId_idx";

-- AlterTable
ALTER TABLE "customers" DROP COLUMN "reviewerId";

-- AlterTable
ALTER TABLE "customer_services" DROP COLUMN "reviewerId";

-- AlterTable
ALTER TABLE "tasks" DROP COLUMN "reviewerId";

-- CreateTable
CREATE TABLE "task_activity_logs" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "actorId" TEXT,
    "actionType" TEXT NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_activity_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "task_activity_logs_taskId_createdAt_idx" ON "task_activity_logs"("taskId", "createdAt");

-- AddForeignKey
ALTER TABLE "task_activity_logs" ADD CONSTRAINT "task_activity_logs_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

