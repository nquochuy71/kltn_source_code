-- AlterTable
ALTER TABLE "leave_requests" ADD COLUMN     "escalatedApproverId" TEXT,
ADD COLUMN     "escalatedAt" TIMESTAMP(3),
ADD COLUMN     "escalationAfterHours" INTEGER NOT NULL DEFAULT 2;

-- AlterTable
ALTER TABLE "leave_type_settings" ADD COLUMN     "escalationAfterHours" INTEGER NOT NULL DEFAULT 2;

-- CreateIndex
CREATE INDEX "leave_requests_escalatedApproverId_status_idx" ON "leave_requests"("escalatedApproverId", "status");

-- CreateIndex
CREATE INDEX "leave_requests_status_escalatedAt_createdAt_idx" ON "leave_requests"("status", "escalatedAt", "createdAt");

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_escalatedApproverId_fkey" FOREIGN KEY ("escalatedApproverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
