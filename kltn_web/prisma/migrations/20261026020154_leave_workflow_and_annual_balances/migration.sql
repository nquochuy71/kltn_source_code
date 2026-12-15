-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LeaveStatus" ADD VALUE 'WITHDRAWN';
ALTER TYPE "LeaveStatus" ADD VALUE 'CANCEL_REQUESTED';
ALTER TYPE "LeaveStatus" ADD VALUE 'CANCELLED';

-- AlterTable
ALTER TABLE "leave_requests" ADD COLUMN     "assignedApproverId" TEXT,
ADD COLUMN     "cancellationReason" TEXT,
ADD COLUMN     "cancellationRejectReason" TEXT,
ADD COLUMN     "cancellationRequestedAt" TIMESTAMP(3),
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledById" TEXT,
ADD COLUMN     "policyDeductAnnualLeave" BOOLEAN,
ADD COLUMN     "policyLabel" TEXT,
ADD COLUMN     "policyWorkCredit" DOUBLE PRECISION,
ADD COLUMN     "workingDates" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "leave_annual_balances" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "allocated" DOUBLE PRECISION NOT NULL,
    "carried" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "adjustment" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "openingUsed" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leave_annual_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_year_charges" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "days" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leave_year_charges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "leave_annual_balances_userId_year_key" ON "leave_annual_balances"("userId", "year");

-- CreateIndex
CREATE INDEX "leave_year_charges_year_idx" ON "leave_year_charges"("year");

-- CreateIndex
CREATE UNIQUE INDEX "leave_year_charges_requestId_year_key" ON "leave_year_charges"("requestId", "year");

-- CreateIndex
CREATE INDEX "leave_requests_assignedApproverId_status_idx" ON "leave_requests"("assignedApproverId", "status");

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_assignedApproverId_fkey" FOREIGN KEY ("assignedApproverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_annual_balances" ADD CONSTRAINT "leave_annual_balances_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_year_charges" ADD CONSTRAINT "leave_year_charges_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "leave_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
