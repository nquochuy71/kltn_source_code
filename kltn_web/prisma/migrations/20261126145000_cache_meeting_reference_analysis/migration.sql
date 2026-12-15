-- CreateEnum
CREATE TYPE "ChatMeetingReferenceAnalysisStatus" AS ENUM ('RUNNING', 'READY', 'FAILED');

-- CreateTable
CREATE TABLE "chat_meeting_reference_analyses" (
    "inviteId" TEXT NOT NULL,
    "runId" UUID NOT NULL,
    "status" "ChatMeetingReferenceAnalysisStatus" NOT NULL,
    "hints" JSONB,
    "errorMessage" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chat_meeting_reference_analyses_pkey" PRIMARY KEY ("inviteId")
);

-- AddForeignKey
ALTER TABLE "chat_meeting_reference_analyses" ADD CONSTRAINT "chat_meeting_reference_analyses_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "chat_meeting_minutes"("inviteId") ON DELETE CASCADE ON UPDATE CASCADE;
