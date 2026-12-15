-- CreateEnum
CREATE TYPE "WorkCalendarExceptionType" AS ENUM ('HOLIDAY', 'COMPANY_OFF', 'WORKING_DAY');

-- AlterTable
ALTER TABLE "leave_requests" ADD COLUMN     "leaveTypeCode" VARCHAR(50);

-- CreateTable
CREATE TABLE "work_calendar_exceptions" (
    "id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "WorkCalendarExceptionType" NOT NULL,
    "isPaid" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_calendar_exceptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_type_settings" (
    "code" VARCHAR(50) NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "deductAnnualLeave" BOOLEAN NOT NULL DEFAULT false,
    "workCredit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "requiresApproval" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leave_type_settings_pkey" PRIMARY KEY ("code")
);

-- CreateIndex
CREATE UNIQUE INDEX "work_calendar_exceptions_date_key" ON "work_calendar_exceptions"("date");

-- CreateIndex
CREATE INDEX "work_calendar_exceptions_type_idx" ON "work_calendar_exceptions"("type");

-- CreateIndex
CREATE INDEX "leave_type_settings_isActive_displayOrder_idx" ON "leave_type_settings"("isActive", "displayOrder");
