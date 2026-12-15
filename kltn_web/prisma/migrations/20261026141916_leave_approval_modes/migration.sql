-- CreateEnum
CREATE TYPE "LeaveApprovalMode" AS ENUM ('NO_VALIDATION', 'TIME_OFF_OFFICER', 'EMPLOYEE_APPROVER', 'BOTH');

-- AlterTable
ALTER TABLE "leave_type_settings" ADD COLUMN     "approvalMode" "LeaveApprovalMode",
ADD COLUMN     "timeOffOfficerId" TEXT;

-- AlterTable
ALTER TABLE "leave_requests" ADD COLUMN     "approvalMode" "LeaveApprovalMode",
ADD COLUMN     "firstApprovedAt" TIMESTAMP(3),
ADD COLUMN     "firstApprovedById" TEXT,
ADD COLUMN     "timeOffOfficerId" TEXT;

-- CreateIndex
CREATE INDEX "leave_type_settings_timeOffOfficerId_idx" ON "leave_type_settings"("timeOffOfficerId");

-- AddForeignKey
ALTER TABLE "leave_type_settings" ADD CONSTRAINT "leave_type_settings_timeOffOfficerId_fkey" FOREIGN KEY ("timeOffOfficerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_timeOffOfficerId_fkey" FOREIGN KEY ("timeOffOfficerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_firstApprovedById_fkey" FOREIGN KEY ("firstApprovedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
