-- CreateEnum
CREATE TYPE "CustomerServiceStatus" AS ENUM ('PENDING', 'ACTIVE', 'PAUSED', 'ENDED');

-- CreateEnum
CREATE TYPE "ServiceContractLinkStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'REPLACED');

-- CreateEnum
CREATE TYPE "PermissionEffect" AS ENUM ('ALLOW', 'DENY');

-- CreateEnum
CREATE TYPE "PayrollStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'PAID_LOCKED');

-- CreateEnum
CREATE TYPE "CronRunStatus" AS ENUM ('RUNNING', 'SUCCESS', 'FAILED', 'ABANDONED');

-- AlterTable
ALTER TABLE "client_task_configs" ADD COLUMN     "customerServiceId" TEXT;

-- AlterTable
ALTER TABLE "customer_services" ADD COLUMN     "status" "CustomerServiceStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "statusEffectiveAt" TIMESTAMP(3),
ADD COLUMN     "statusReason" TEXT,
ADD COLUMN     "statusUpdatedById" TEXT,
ADD COLUMN     "workFrequency" TEXT;

-- AlterTable
ALTER TABLE "task_stages" ADD COLUMN     "frequency" TEXT NOT NULL DEFAULT 'THANG';

-- AlterTable
ALTER TABLE "task_templates" ADD COLUMN     "frequencyOverride" TEXT,
ADD COLUMN     "yearlyMonth" INTEGER;

-- CreateTable
CREATE TABLE "customer_service_contract_links" (
    "id" TEXT NOT NULL,
    "customerServiceId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "contractServiceItemId" TEXT,
    "status" "ServiceContractLinkStatus" NOT NULL DEFAULT 'ACTIVE',
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_service_contract_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_permission_overrides" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "permission" TEXT NOT NULL,
    "effect" "PermissionEffect" NOT NULL,
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_permission_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payrolls" (
    "id" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workDays" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "standardDays" DOUBLE PRECISION NOT NULL DEFAULT 26,
    "baseSalary" BIGINT NOT NULL DEFAULT 0,
    "allowance" BIGINT NOT NULL DEFAULT 0,
    "overtime" BIGINT NOT NULL DEFAULT 0,
    "bonus" BIGINT NOT NULL DEFAULT 0,
    "deduction" BIGINT NOT NULL DEFAULT 0,
    "gross" BIGINT NOT NULL DEFAULT 0,
    "bhEmployee" BIGINT NOT NULL DEFAULT 0,
    "personalDeduction" BIGINT NOT NULL DEFAULT 11000000,
    "dependentDeduction" BIGINT NOT NULL DEFAULT 0,
    "taxable" BIGINT NOT NULL DEFAULT 0,
    "tncn" BIGINT NOT NULL DEFAULT 0,
    "netSalary" BIGINT NOT NULL DEFAULT 0,
    "status" "PayrollStatus" NOT NULL DEFAULT 'DRAFT',
    "note" TEXT,
    "rejectReason" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payrolls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cron_runs" (
    "id" TEXT NOT NULL,
    "jobName" TEXT NOT NULL,
    "scheduleKey" TEXT NOT NULL,
    "status" "CronRunStatus" NOT NULL DEFAULT 'RUNNING',
    "triggeredBy" TEXT NOT NULL DEFAULT 'SCHEDULER',
    "requestedPeriod" TEXT,
    "dryRun" BOOLEAN NOT NULL DEFAULT false,
    "schedulerName" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "leaseExpiresAt" TIMESTAMP(3) NOT NULL,
    "scannedCount" INTEGER NOT NULL DEFAULT 0,
    "createdCount" INTEGER NOT NULL DEFAULT 0,
    "updatedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "errorSummary" TEXT,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cron_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customer_service_contract_links_customerServiceId_idx" ON "customer_service_contract_links"("customerServiceId");

-- CreateIndex
CREATE INDEX "customer_service_contract_links_contractId_idx" ON "customer_service_contract_links"("contractId");

-- CreateIndex
CREATE INDEX "customer_service_contract_links_contractServiceItemId_idx" ON "customer_service_contract_links"("contractServiceItemId");

-- CreateIndex
CREATE INDEX "customer_service_contract_links_status_idx" ON "customer_service_contract_links"("status");

-- CreateIndex
CREATE UNIQUE INDEX "user_permission_overrides_userId_permission_key" ON "user_permission_overrides"("userId", "permission");

-- CreateIndex
CREATE INDEX "payrolls_period_idx" ON "payrolls"("period");

-- CreateIndex
CREATE INDEX "payrolls_userId_idx" ON "payrolls"("userId");

-- CreateIndex
CREATE INDEX "payrolls_status_idx" ON "payrolls"("status");

-- CreateIndex
CREATE UNIQUE INDEX "payrolls_period_userId_key" ON "payrolls"("period", "userId");

-- CreateIndex
CREATE INDEX "cron_runs_jobName_status_idx" ON "cron_runs"("jobName", "status");

-- CreateIndex
CREATE INDEX "cron_runs_startedAt_idx" ON "cron_runs"("startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "cron_runs_jobName_scheduleKey_key" ON "cron_runs"("jobName", "scheduleKey");

-- CreateIndex
CREATE INDEX "customer_services_status_idx" ON "customer_services"("status");

-- AddForeignKey
ALTER TABLE "customer_services" ADD CONSTRAINT "customer_services_statusUpdatedById_fkey" FOREIGN KEY ("statusUpdatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_services" ADD CONSTRAINT "customer_services_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_services" ADD CONSTRAINT "customer_services_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_services" ADD CONSTRAINT "customer_services_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_service_contract_links" ADD CONSTRAINT "customer_service_contract_links_customerServiceId_fkey" FOREIGN KEY ("customerServiceId") REFERENCES "customer_services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_service_contract_links" ADD CONSTRAINT "customer_service_contract_links_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_service_contract_links" ADD CONSTRAINT "customer_service_contract_links_contractServiceItemId_fkey" FOREIGN KEY ("contractServiceItemId") REFERENCES "contract_service_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_service_contract_links" ADD CONSTRAINT "customer_service_contract_links_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_task_configs" ADD CONSTRAINT "client_task_configs_customerServiceId_fkey" FOREIGN KEY ("customerServiceId") REFERENCES "customer_services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_permission_overrides" ADD CONSTRAINT "user_permission_overrides_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payrolls" ADD CONSTRAINT "payrolls_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payrolls" ADD CONSTRAINT "payrolls_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
