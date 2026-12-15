-- CreateTable
CREATE TABLE "MobileGoogleOAuthAttempt" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "verifierEncrypted" TEXT NOT NULL,
    "redirectUri" TEXT NOT NULL,
    "returnUri" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MobileGoogleOAuthAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MobileGoogleOAuthAttempt_expiresAt_idx" ON "MobileGoogleOAuthAttempt"("expiresAt");

-- CreateIndex
CREATE INDEX "MobileGoogleOAuthAttempt_sessionId_idx" ON "MobileGoogleOAuthAttempt"("sessionId");

-- AddForeignKey
ALTER TABLE "MobileGoogleOAuthAttempt" ADD CONSTRAINT "MobileGoogleOAuthAttempt_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "MobileSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
