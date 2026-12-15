-- CreateTable
CREATE TABLE "chat_meeting_minutes" (
    "inviteId" TEXT NOT NULL,
    "transcript" TEXT NOT NULL,
    "draft" JSONB NOT NULL,
    "approved" JSONB,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chat_meeting_minutes_pkey" PRIMARY KEY ("inviteId")
);

-- AddForeignKey
ALTER TABLE "chat_meeting_minutes" ADD CONSTRAINT "chat_meeting_minutes_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "chat_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
