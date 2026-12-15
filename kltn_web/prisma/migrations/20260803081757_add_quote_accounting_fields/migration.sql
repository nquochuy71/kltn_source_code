-- CreateEnum
CREATE TYPE "OnboardingStatus" AS ENUM ('PENDING', 'COLLECTING', 'CHECKING', 'READY', 'ACTIVE', 'PAUSED');

-- CreateEnum
CREATE TYPE "DocumentStatus" AS ENUM ('MISSING', 'SUBMITTED', 'VERIFIED');

-- AlterEnum
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = 'CustomerType'
          AND e.enumlabel = 'OTHER'
    ) THEN
        ALTER TYPE "CustomerType" ADD VALUE 'OTHER';
    END IF;
END$$;

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = 'LeadStatus'
          AND e.enumlabel = 'VERIFIED'
    ) THEN
        ALTER TYPE "LeadStatus" ADD VALUE 'VERIFIED';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = 'LeadStatus'
          AND e.enumlabel = 'DOC_COLLECTED'
    ) THEN
        ALTER TYPE "LeadStatus" ADD VALUE 'DOC_COLLECTED';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = 'LeadStatus'
          AND e.enumlabel = 'SIGNING'
    ) THEN
        ALTER TYPE "LeadStatus" ADD VALUE 'SIGNING';
    END IF;
END$$;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "departmentId" TEXT,
ADD COLUMN     "jobTitleId" TEXT,
ADD COLUMN     "positionId" TEXT;

-- AlterTable
ALTER TABLE "contract_service_items" ADD COLUMN     "applicablePeriod" TEXT,
ADD COLUMN     "documentVolume" TEXT,
ADD COLUMN     "scopeExcluded" TEXT,
ADD COLUMN     "scopeIncluded" TEXT;

-- AlterTable
ALTER TABLE "contracts" ADD COLUMN     "discountPercent" DOUBLE PRECISION DEFAULT 0,
ADD COLUMN     "paymentTerms" TEXT;

-- AlterTable
ALTER TABLE "custom_field_definitions" ADD COLUMN     "applicableCustomerTypes" TEXT;

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "accountingSoft" TEXT,
ADD COLUMN     "employeeCount" INTEGER,
ADD COLUMN     "estimatedDocuments" INTEGER,
ADD COLUMN     "firstTaxPeriod" TEXT,
ADD COLUMN     "hasPayrollBhxh" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "invoiceSoft" TEXT,
ADD COLUMN     "onboardingStatus" "OnboardingStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "priorAccountingStatus" TEXT,
ADD COLUMN     "priorTaxObligation" TEXT,
ADD COLUMN     "serviceStartDate" TIMESTAMP(3),
ADD COLUMN     "taxAgent" TEXT,
ADD COLUMN     "taxPeriod" TEXT,
ADD COLUMN     "vatMethod" TEXT;

-- AlterTable
ALTER TABLE "lead_items" ADD COLUMN     "applicablePeriod" TEXT,
ADD COLUMN     "documentVolume" TEXT,
ADD COLUMN     "scopeExcluded" TEXT,
ADD COLUMN     "scopeIncluded" TEXT;

-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "accountingSoft" TEXT,
ADD COLUMN     "address" TEXT,
ADD COLUMN     "businessField" TEXT,
ADD COLUMN     "customerType" "CustomerType" NOT NULL DEFAULT 'ENTERPRISE',
ADD COLUMN     "discountPercent" DOUBLE PRECISION DEFAULT 0,
ADD COLUMN     "employeeCount" INTEGER,
ADD COLUMN     "establishedAt" TIMESTAMP(3),
ADD COLUMN     "estimatedDocuments" INTEGER,
ADD COLUMN     "firstTaxPeriod" TEXT,
ADD COLUMN     "hasPayrollBhxh" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "identityCard" TEXT,
ADD COLUMN     "invoiceSoft" TEXT,
ADD COLUMN     "paymentTerms" TEXT,
ADD COLUMN     "priorAccountingStatus" TEXT,
ADD COLUMN     "priorTaxObligation" TEXT,
ADD COLUMN     "taxAgent" TEXT,
ADD COLUMN     "taxPeriod" TEXT,
ADD COLUMN     "vatMethod" TEXT,
ADD COLUMN     "vatPercent" DOUBLE PRECISION DEFAULT 10;

-- AlterTable
ALTER TABLE "task_templates" ADD COLUMN     "deadlineBase" TEXT,
ADD COLUMN     "deadlineOffset" INTEGER,
ADD COLUMN     "performerRole" TEXT,
ADD COLUMN     "requiresReview" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "task_comments" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_profile" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'DHP ERP/CRM',
    "slogan" TEXT DEFAULT 'Hệ thống quản trị hợp nhất',
    "logoUrl" TEXT,
    "address" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "departments" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "managerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "positions" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "positions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_titles" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "job_titles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_roles" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "custom_roles_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "id" TEXT NOT NULL,
    "roleCode" TEXT NOT NULL,
    "permission" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roleCode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "timekeeping_settings" (
    "id" TEXT NOT NULL,
    "effectiveDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "versionNote" TEXT,
    "lateThreshold" TEXT NOT NULL DEFAULT '08:30',
    "standardCheckIn" TEXT NOT NULL DEFAULT '08:00',
    "standardCheckOut" TEXT NOT NULL DEFAULT '17:00',
    "workingDays" TEXT[] DEFAULT ARRAY['T2', 'T3', 'T4', 'T5', 'T6', 'T7']::TEXT[],
    "specialHolidays" TEXT,
    "standardDaysCount" INTEGER NOT NULL DEFAULT 26,
    "maxWorkHoursPerDay" DOUBLE PRECISION NOT NULL DEFAULT 8.0,
    "allowedVarianceHours" DOUBLE PRECISION NOT NULL DEFAULT 2.0,
    "remoteApprovalType" TEXT NOT NULL DEFAULT 'Quản lý trực tiếp',
    "strictGps" BOOLEAN NOT NULL DEFAULT false,
    "rolesRequireSelfie" TEXT[] DEFAULT ARRAY['ACCOUNTANT', 'SALES', 'HR', 'FINANCE']::TEXT[],
    "gpsLocations" JSONB,
    "customerLocations" JSONB,
    "allowRemoteCheckIn" BOOLEAN NOT NULL DEFAULT true,
    "requireWfhApproval" BOOLEAN NOT NULL DEFAULT true,
    "mobileAppGpsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "autoGpsCheckIn" BOOLEAN NOT NULL DEFAULT true,
    "lunchBreakStart" TEXT NOT NULL DEFAULT '12:00',
    "lunchBreakEnd" TEXT NOT NULL DEFAULT '13:00',
    "lunchBreakDuration" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "allowEarlyCheckInMinutes" INTEGER NOT NULL DEFAULT 30,
    "allowLateCheckOutMinutes" INTEGER NOT NULL DEFAULT 15,
    "minOtMinutes" INTEGER NOT NULL DEFAULT 30,
    "otRoundingMinutes" INTEGER NOT NULL DEFAULT 15,
    "maxCheckInPerDay" INTEGER NOT NULL DEFAULT 2,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "timekeeping_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "timekeeping_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "checkInTime" TIMESTAMP(3),
    "checkOutTime" TIMESTAMP(3),
    "checkInPhoto" TEXT,
    "checkOutPhoto" TEXT,
    "checkInLat" DOUBLE PRECISION,
    "checkInLng" DOUBLE PRECISION,
    "checkOutLat" DOUBLE PRECISION,
    "checkOutLng" DOUBLE PRECISION,
    "checkInLocationName" TEXT,
    "checkOutLocationName" TEXT,
    "autoCheckIn" BOOLEAN NOT NULL DEFAULT false,
    "autoCheckOut" BOOLEAN NOT NULL DEFAULT false,
    "lastSeenAt" TIMESTAMP(3),
    "lastSeenAtSite" BOOLEAN NOT NULL DEFAULT false,
    "lastSeenLat" DOUBLE PRECISION,
    "lastSeenLng" DOUBLE PRECISION,
    "isLate" BOOLEAN NOT NULL DEFAULT false,
    "isEarlyLeave" BOOLEAN NOT NULL DEFAULT false,
    "isFlaggedLocation" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'NORMAL',
    "workHours" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "timekeeping_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_onboarding_documents" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "status" "DocumentStatus" NOT NULL DEFAULT 'MISSING',
    "note" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "verifiedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_onboarding_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "onboarding_histories" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "fromStatus" "OnboardingStatus" NOT NULL,
    "toStatus" "OnboardingStatus" NOT NULL,
    "reason" TEXT,
    "changedById" TEXT NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "onboarding_histories_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "task_comments_taskId_idx" ON "task_comments"("taskId");

-- CreateIndex
CREATE INDEX "task_comments_userId_idx" ON "task_comments"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "departments_name_key" ON "departments"("name");

-- CreateIndex
CREATE UNIQUE INDEX "departments_code_key" ON "departments"("code");

-- CreateIndex
CREATE UNIQUE INDEX "positions_departmentId_code_key" ON "positions"("departmentId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "job_titles_name_key" ON "job_titles"("name");

-- CreateIndex
CREATE UNIQUE INDEX "job_titles_code_key" ON "job_titles"("code");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_roleCode_permission_key" ON "role_permissions"("roleCode", "permission");

-- CreateIndex
CREATE UNIQUE INDEX "user_roles_userId_roleCode_key" ON "user_roles"("userId", "roleCode");

-- CreateIndex
CREATE INDEX "timekeeping_settings_effectiveDate_idx" ON "timekeeping_settings"("effectiveDate");

-- CreateIndex
CREATE INDEX "timekeeping_logs_userId_idx" ON "timekeeping_logs"("userId");

-- CreateIndex
CREATE INDEX "timekeeping_logs_date_idx" ON "timekeeping_logs"("date");

-- CreateIndex
CREATE INDEX "timekeeping_logs_status_idx" ON "timekeeping_logs"("status");

-- CreateIndex
CREATE UNIQUE INDEX "timekeeping_logs_userId_date_key" ON "timekeeping_logs"("userId", "date");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "positions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_jobTitleId_fkey" FOREIGN KEY ("jobTitleId") REFERENCES "job_titles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_comments" ADD CONSTRAINT "task_comments_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_comments" ADD CONSTRAINT "task_comments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "positions" ADD CONSTRAINT "positions_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_roleCode_fkey" FOREIGN KEY ("roleCode") REFERENCES "custom_roles"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_roleCode_fkey" FOREIGN KEY ("roleCode") REFERENCES "custom_roles"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timekeeping_logs" ADD CONSTRAINT "timekeeping_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_onboarding_documents" ADD CONSTRAINT "customer_onboarding_documents_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_onboarding_documents" ADD CONSTRAINT "customer_onboarding_documents_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "onboarding_histories" ADD CONSTRAINT "onboarding_histories_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "onboarding_histories" ADD CONSTRAINT "onboarding_histories_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
