/*
  Warnings:

  - A unique constraint covering the columns `[customerServiceId,period,type]` on the table `tasks` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "LeaveType" AS ENUM ('ANNUAL', 'SICK', 'UNPAID', 'MATERNITY', 'OTHER');

-- CreateEnum
CREATE TYPE "LeaveStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ContractStatus" AS ENUM ('DRAFT', 'ACTIVE', 'EXPIRED', 'TERMINATED');

-- AlterTable
ALTER TABLE "task_checklist_items" ADD COLUMN     "isRequired" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "customerServiceId" TEXT,
ADD COLUMN     "isGate" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "prerequisiteTemplateId" TEXT,
ADD COLUMN     "requiresReview" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sopSnapshot" JSONB;

-- CreateTable
CREATE TABLE "task_template_checklists" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "isRequired" BOOLEAN NOT NULL DEFAULT true,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "task_template_checklists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_profiles" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "code" TEXT,
    "avatarKey" TEXT,
    "position" TEXT,
    "contractType" TEXT,
    "employmentType" TEXT,
    "hireDate" TIMESTAMP(3),
    "idNumber" TEXT,
    "birthday" TIMESTAMP(3),
    "phone" TEXT,
    "address" TEXT,
    "baseSalary" BIGINT,
    "payGrade" INTEGER,
    "diligenceGrade" TEXT,
    "allowPhone" BOOLEAN NOT NULL DEFAULT false,
    "allowFuel" BOOLEAN NOT NULL DEFAULT false,
    "allowMeal" BOOLEAN NOT NULL DEFAULT false,
    "taxCode" TEXT,
    "dependents" INTEGER NOT NULL DEFAULT 0,
    "hasBhxh" BOOLEAN NOT NULL DEFAULT false,
    "annualLeave" INTEGER NOT NULL DEFAULT 12,
    "leaveUsed" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "employee_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "internal_labor_contracts" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "contractNo" TEXT,
    "contractType" TEXT NOT NULL,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "salary" BIGINT,
    "status" "ContractStatus" NOT NULL DEFAULT 'DRAFT',
    "fileKey" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "internal_labor_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_requests" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "approverId" TEXT,
    "leaveType" "LeaveType" NOT NULL DEFAULT 'ANNUAL',
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "daysCount" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "reason" TEXT NOT NULL,
    "status" "LeaveStatus" NOT NULL DEFAULT 'PENDING',
    "approvedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leave_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "remote_work_requests" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "approverId" TEXT,
    "workDate" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "LeaveStatus" NOT NULL DEFAULT 'PENDING',
    "approvedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "remote_work_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "task_template_checklists_templateId_idx" ON "task_template_checklists"("templateId");

-- CreateIndex
CREATE UNIQUE INDEX "employee_profiles_userId_key" ON "employee_profiles"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "employee_profiles_code_key" ON "employee_profiles"("code");

-- CreateIndex
CREATE INDEX "internal_labor_contracts_userId_idx" ON "internal_labor_contracts"("userId");

-- CreateIndex
CREATE INDEX "internal_labor_contracts_endDate_idx" ON "internal_labor_contracts"("endDate");

-- CreateIndex
CREATE INDEX "leave_requests_userId_idx" ON "leave_requests"("userId");

-- CreateIndex
CREATE INDEX "leave_requests_status_idx" ON "leave_requests"("status");

-- CreateIndex
CREATE INDEX "remote_work_requests_userId_idx" ON "remote_work_requests"("userId");

-- CreateIndex
CREATE INDEX "remote_work_requests_workDate_idx" ON "remote_work_requests"("workDate");

-- CreateIndex
CREATE INDEX "remote_work_requests_status_idx" ON "remote_work_requests"("status");

-- CreateIndex
CREATE INDEX "tasks_customerServiceId_idx" ON "tasks"("customerServiceId");

-- CreateIndex
CREATE UNIQUE INDEX "tasks_customerServiceId_period_type_key" ON "tasks"("customerServiceId", "period", "type");

-- AddForeignKey
ALTER TABLE "task_template_checklists" ADD CONSTRAINT "task_template_checklists_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "task_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_customerServiceId_fkey" FOREIGN KEY ("customerServiceId") REFERENCES "customer_services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_profiles" ADD CONSTRAINT "employee_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "internal_labor_contracts" ADD CONSTRAINT "internal_labor_contracts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "remote_work_requests" ADD CONSTRAINT "remote_work_requests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "remote_work_requests" ADD CONSTRAINT "remote_work_requests_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
