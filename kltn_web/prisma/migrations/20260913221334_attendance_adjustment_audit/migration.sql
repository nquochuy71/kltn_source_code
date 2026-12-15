-- CreateEnum
CREATE TYPE "TimekeepingAdjustmentDecision" AS ENUM ('APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "timekeeping_adjustments" (
    "id" TEXT NOT NULL,
    "timekeepingLogId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "decision" "TimekeepingAdjustmentDecision" NOT NULL,
    "issueCodes" TEXT[],
    "previousCheckInTime" TIMESTAMP(3),
    "previousCheckOutTime" TIMESTAMP(3),
    "adjustedCheckInTime" TIMESTAMP(3),
    "adjustedCheckOutTime" TIMESTAMP(3),
    "reason" TEXT NOT NULL,
    "reviewedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "timekeeping_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "timekeeping_adjustments_userId_date_createdAt_idx" ON "timekeeping_adjustments"("userId", "date", "createdAt");

-- CreateIndex
CREATE INDEX "timekeeping_adjustments_timekeepingLogId_idx" ON "timekeeping_adjustments"("timekeepingLogId");

-- CreateIndex
CREATE INDEX "timekeeping_adjustments_reviewedById_idx" ON "timekeeping_adjustments"("reviewedById");

-- CreateIndex
CREATE INDEX "timekeeping_adjustments_decision_idx" ON "timekeeping_adjustments"("decision");

-- AddForeignKey
ALTER TABLE "timekeeping_adjustments" ADD CONSTRAINT "timekeeping_adjustments_timekeepingLogId_fkey" FOREIGN KEY ("timekeepingLogId") REFERENCES "timekeeping_logs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timekeeping_adjustments" ADD CONSTRAINT "timekeeping_adjustments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timekeeping_adjustments" ADD CONSTRAINT "timekeeping_adjustments_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
