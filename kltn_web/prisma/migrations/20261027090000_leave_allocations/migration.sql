-- CreateEnum
CREATE TYPE "LeaveAllocationType" AS ENUM ('REGULAR', 'ACCRUAL');

-- CreateEnum
CREATE TYPE "LeaveAllocationStatus" AS ENUM ('PENDING', 'APPROVED', 'REFUSED');

-- CreateEnum
CREATE TYPE "LeaveAccrualFrequency" AS ENUM ('MONTHLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "LeaveAccrualGainTime" AS ENUM ('START', 'END');

-- CreateEnum
CREATE TYPE "LeaveCarryOverMode" AS ENUM ('NONE', 'ALL', 'LIMITED');

-- AlterTable
ALTER TABLE "leave_type_settings" ADD COLUMN     "allocationApprovalRequired" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "employeeAllocationRequests" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "employee_profiles" ALTER COLUMN "annualLeave" SET DEFAULT 0;

-- AlterTable
ALTER TABLE "leave_requests" ADD COLUMN     "balanceTypeCode" VARCHAR(50);

-- CreateTable
CREATE TABLE "leave_accrual_plans" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "leaveTypeCode" VARCHAR(50),
    "frequency" "LeaveAccrualFrequency" NOT NULL DEFAULT 'MONTHLY',
    "daysPerPeriod" DOUBLE PRECISION NOT NULL,
    "gainTime" "LeaveAccrualGainTime" NOT NULL DEFAULT 'END',
    "capDays" DOUBLE PRECISION,
    "carryOver" "LeaveCarryOverMode" NOT NULL DEFAULT 'NONE',
    "carryOverLimit" DOUBLE PRECISION,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leave_accrual_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_allocations" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "leaveTypeCode" VARCHAR(50) NOT NULL,
    "name" TEXT NOT NULL,
    "type" "LeaveAllocationType" NOT NULL DEFAULT 'REGULAR',
    "status" "LeaveAllocationStatus" NOT NULL DEFAULT 'PENDING',
    "days" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "startDate" VARCHAR(10) NOT NULL,
    "endDate" VARCHAR(10),
    "planId" TEXT,
    "createdById" TEXT NOT NULL,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "refusalReason" TEXT,
    "note" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "legacyBalanceId" TEXT,
    "legacyOpeningUsed" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leave_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_allocation_credits" (
    "id" TEXT NOT NULL,
    "allocationId" TEXT NOT NULL,
    "key" VARCHAR(80) NOT NULL,
    "days" DOUBLE PRECISION NOT NULL,
    "effectiveDate" VARCHAR(10) NOT NULL,
    "expiresAt" VARCHAR(10),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leave_allocation_credits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_allocation_debits" (
    "id" TEXT NOT NULL,
    "creditId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "date" VARCHAR(10) NOT NULL,
    "days" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leave_allocation_debits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "leave_accrual_plans_isActive_leaveTypeCode_idx" ON "leave_accrual_plans"("isActive", "leaveTypeCode");

-- CreateIndex
CREATE UNIQUE INDEX "leave_allocations_legacyBalanceId_key" ON "leave_allocations"("legacyBalanceId");

-- CreateIndex
CREATE INDEX "leave_allocations_userId_leaveTypeCode_status_idx" ON "leave_allocations"("userId", "leaveTypeCode", "status");

-- CreateIndex
CREATE INDEX "leave_allocations_status_type_idx" ON "leave_allocations"("status", "type");

-- CreateIndex
CREATE INDEX "leave_allocation_credits_effectiveDate_expiresAt_idx" ON "leave_allocation_credits"("effectiveDate", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "leave_allocation_credits_allocationId_key_key" ON "leave_allocation_credits"("allocationId", "key");

-- CreateIndex
CREATE INDEX "leave_allocation_debits_creditId_idx" ON "leave_allocation_debits"("creditId");

-- CreateIndex
CREATE UNIQUE INDEX "leave_allocation_debits_requestId_creditId_date_key" ON "leave_allocation_debits"("requestId", "creditId", "date");

-- AddForeignKey
ALTER TABLE "leave_allocations" ADD CONSTRAINT "leave_allocations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_allocations" ADD CONSTRAINT "leave_allocations_planId_fkey" FOREIGN KEY ("planId") REFERENCES "leave_accrual_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_allocations" ADD CONSTRAINT "leave_allocations_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_allocations" ADD CONSTRAINT "leave_allocations_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_allocations" ADD CONSTRAINT "leave_allocations_legacyBalanceId_fkey" FOREIGN KEY ("legacyBalanceId") REFERENCES "leave_annual_balances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_allocation_credits" ADD CONSTRAINT "leave_allocation_credits_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "leave_allocations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_allocation_debits" ADD CONSTRAINT "leave_allocation_debits_creditId_fkey" FOREIGN KEY ("creditId") REFERENCES "leave_allocation_credits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_allocation_debits" ADD CONSTRAINT "leave_allocation_debits_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "leave_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
