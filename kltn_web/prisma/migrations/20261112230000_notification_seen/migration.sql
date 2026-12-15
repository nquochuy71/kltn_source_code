-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "seenAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "notifications_userId_read_seenAt_idx" ON "notifications"("userId", "read", "seenAt");
