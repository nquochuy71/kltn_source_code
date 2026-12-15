-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "adHocAssignmentBatchId" UUID;

-- CreateIndex
CREATE INDEX "tasks_adHocAssignmentBatchId_idx" ON "tasks"("adHocAssignmentBatchId");
