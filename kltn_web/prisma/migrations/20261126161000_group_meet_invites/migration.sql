-- AlterTable
ALTER TABLE "chat_messages" ADD COLUMN     "meetingInviteRootId" TEXT;

-- CreateIndex
CREATE INDEX "chat_messages_meetingInviteRootId_idx" ON "chat_messages"("meetingInviteRootId");

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_meetingInviteRootId_fkey" FOREIGN KEY ("meetingInviteRootId") REFERENCES "chat_messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

