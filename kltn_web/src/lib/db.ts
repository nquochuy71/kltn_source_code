import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

const cachedClient = globalForPrisma.prisma;
export const prisma =
  cachedClient?.taskHandover && cachedClient.chatMeetingMinutes && cachedClient.chatMeetingTranscriptPart
    && cachedClient.chatMeetingReference && cachedClient.chatMeetingReferenceAnalysis
    ? cachedClient
    : new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
