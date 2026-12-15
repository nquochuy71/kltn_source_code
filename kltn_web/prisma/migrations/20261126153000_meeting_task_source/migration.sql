-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "meetingActionKey" TEXT,
ADD COLUMN     "meetingInviteId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "tasks_meetingInviteId_meetingActionKey_key" ON "tasks"("meetingInviteId", "meetingActionKey");

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_meetingInviteId_fkey" FOREIGN KEY ("meetingInviteId") REFERENCES "chat_meeting_minutes"("inviteId") ON DELETE SET NULL ON UPDATE CASCADE;
