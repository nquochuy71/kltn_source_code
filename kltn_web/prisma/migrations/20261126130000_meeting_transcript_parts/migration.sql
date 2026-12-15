-- CreateTable
CREATE TABLE "chat_meeting_transcript_parts" (
    "inviteId" TEXT NOT NULL,
    "recordingId" UUID NOT NULL,
    "partIndex" INTEGER NOT NULL,
    "partCount" INTEGER NOT NULL,
    "transcript" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_meeting_transcript_parts_pkey" PRIMARY KEY ("inviteId","recordingId","partIndex")
);

-- CreateIndex
CREATE INDEX "chat_meeting_transcript_parts_createdAt_idx" ON "chat_meeting_transcript_parts"("createdAt");

-- AddForeignKey
ALTER TABLE "chat_meeting_transcript_parts" ADD CONSTRAINT "chat_meeting_transcript_parts_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "chat_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
