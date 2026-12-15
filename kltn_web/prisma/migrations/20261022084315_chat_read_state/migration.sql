-- AlterTable
ALTER TABLE "chat_participants" ADD COLUMN     "lastReadAt" TIMESTAMP(3),
ADD COLUMN     "lastReadMessageId" TEXT;
