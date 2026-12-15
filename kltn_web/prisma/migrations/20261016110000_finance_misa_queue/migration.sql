-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "MisaIssueStatus" ADD VALUE 'QUEUED';
ALTER TYPE "MisaIssueStatus" ADD VALUE 'FAILED';

-- AlterTable
ALTER TABLE "misa_invoice_issues" ADD COLUMN     "lastCheckError" TEXT,
ADD COLUMN     "nextRunAt" TIMESTAMP(3),
ADD COLUMN     "queuedAt" TIMESTAMP(3),
ADD COLUMN     "queuedById" TEXT,
ADD COLUMN     "reconcileAttempts" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "misa_invoice_issues_accountKey_series_queuedAt_idx" ON "misa_invoice_issues"("accountKey", "series", "queuedAt");

-- CreateIndex
CREATE INDEX "misa_invoice_issues_status_nextRunAt_idx" ON "misa_invoice_issues"("status", "nextRunAt");
