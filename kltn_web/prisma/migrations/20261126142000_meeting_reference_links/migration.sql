-- CreateTable
CREATE TABLE "chat_meeting_references" (
    "inviteId" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_meeting_references_pkey" PRIMARY KEY ("inviteId","targetType","targetId")
);

-- AddForeignKey
ALTER TABLE "chat_meeting_references" ADD CONSTRAINT "chat_meeting_references_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "chat_meeting_minutes"("inviteId") ON DELETE CASCADE ON UPDATE CASCADE;
