-- CreateTable
CREATE TABLE "google_oauth_connections" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "googleEmail" TEXT,
    "accessTokenEncrypted" TEXT NOT NULL,
    "refreshTokenEncrypted" TEXT,
    "accessTokenExpiresAt" TIMESTAMP(3),
    "scope" TEXT,
    "tokenType" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "google_oauth_connections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "google_oauth_connections_userId_key" ON "google_oauth_connections"("userId");

-- CreateIndex
CREATE INDEX "google_oauth_connections_accessTokenExpiresAt_idx" ON "google_oauth_connections"("accessTokenExpiresAt");

-- AddForeignKey
ALTER TABLE "google_oauth_connections" ADD CONSTRAINT "google_oauth_connections_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
