-- CreateEnum
CREATE TYPE "DeliverableType" AS ENUM ('FILE', 'LINK');

-- AlterEnum
ALTER TYPE "AttachmentKind" ADD VALUE 'TASK_DELIVERABLE';

-- AlterTable
ALTER TABLE "attachments" ADD COLUMN     "taskId" TEXT;

-- AlterTable
ALTER TABLE "task_reverts" ADD COLUMN     "metadata" JSONB;

-- CreateTable
CREATE TABLE "task_deliverables" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "type" "DeliverableType" NOT NULL,
    "title" TEXT NOT NULL,
    "attachmentId" TEXT,
    "url" TEXT,
    "note" TEXT,
    "isFinal" BOOLEAN NOT NULL DEFAULT false,
    "isLocked" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "task_deliverables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_review_submissions" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "deliverableIds" JSONB NOT NULL,
    "submissionNote" TEXT,
    "submittedById" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3),
    "approvedById" TEXT,

    CONSTRAINT "task_review_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "task_deliverables_attachmentId_key" ON "task_deliverables"("attachmentId");

-- CreateIndex
CREATE INDEX "task_deliverables_taskId_deletedAt_idx" ON "task_deliverables"("taskId", "deletedAt");

-- CreateIndex
CREATE INDEX "task_deliverables_createdById_idx" ON "task_deliverables"("createdById");

-- CreateIndex
CREATE INDEX "task_review_submissions_taskId_submittedAt_idx" ON "task_review_submissions"("taskId", "submittedAt");

-- CreateIndex
CREATE INDEX "attachments_taskId_idx" ON "attachments"("taskId");

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_deliverables" ADD CONSTRAINT "task_deliverables_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_deliverables" ADD CONSTRAINT "task_deliverables_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "attachments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_deliverables" ADD CONSTRAINT "task_deliverables_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_review_submissions" ADD CONSTRAINT "task_review_submissions_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_review_submissions" ADD CONSTRAINT "task_review_submissions_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
