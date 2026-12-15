-- AlterEnum
ALTER TYPE "TaskStatus" ADD VALUE 'DELIVERED';

-- CreateTable
CREATE TABLE "task_handovers" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "deliverableIds" JSONB NOT NULL,
    "recipient" TEXT,
    "note" TEXT,
    "handedOverById" TEXT NOT NULL,
    "handedOverAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "invalidatedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "task_handovers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "task_handovers_taskId_handedOverAt_idx" ON "task_handovers"("taskId", "handedOverAt");

-- AddForeignKey
ALTER TABLE "task_handovers" ADD CONSTRAINT "task_handovers_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_handovers" ADD CONSTRAINT "task_handovers_handedOverById_fkey" FOREIGN KEY ("handedOverById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
