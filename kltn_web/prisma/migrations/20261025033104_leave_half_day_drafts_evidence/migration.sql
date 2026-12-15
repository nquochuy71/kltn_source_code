-- CreateEnum
CREATE TYPE "LeaveDayPeriod" AS ENUM ('FULL_DAY', 'MORNING', 'AFTERNOON');

-- AlterTable
ALTER TABLE "employee_profiles" ALTER COLUMN "leaveUsed" SET DEFAULT 0,
ALTER COLUMN "leaveUsed" SET DATA TYPE DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "leave_requests" ADD COLUMN     "period" "LeaveDayPeriod" NOT NULL DEFAULT 'FULL_DAY';

-- CreateTable
CREATE TABLE "leave_drafts" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "leaveTypeCode" VARCHAR(50),
    "startDate" VARCHAR(10),
    "endDate" VARCHAR(10),
    "period" "LeaveDayPeriod" NOT NULL DEFAULT 'FULL_DAY',
    "reason" TEXT NOT NULL DEFAULT '',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "submittedRequestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leave_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_attachments" (
    "id" TEXT NOT NULL,
    "draftId" TEXT NOT NULL,
    "requestId" TEXT,
    "originalName" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leave_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "leave_drafts_submittedRequestId_key" ON "leave_drafts"("submittedRequestId");

-- CreateIndex
CREATE INDEX "leave_drafts_userId_submittedRequestId_updatedAt_idx" ON "leave_drafts"("userId", "submittedRequestId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "leave_attachments_storageKey_key" ON "leave_attachments"("storageKey");

-- CreateIndex
CREATE INDEX "leave_attachments_draftId_idx" ON "leave_attachments"("draftId");

-- CreateIndex
CREATE INDEX "leave_attachments_requestId_idx" ON "leave_attachments"("requestId");

-- AddForeignKey
ALTER TABLE "leave_drafts" ADD CONSTRAINT "leave_drafts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_drafts" ADD CONSTRAINT "leave_drafts_submittedRequestId_fkey" FOREIGN KEY ("submittedRequestId") REFERENCES "leave_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_attachments" ADD CONSTRAINT "leave_attachments_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "leave_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_attachments" ADD CONSTRAINT "leave_attachments_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "leave_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
