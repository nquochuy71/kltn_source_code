-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "pushPending" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "mobile_push_devices" (
    "id" TEXT NOT NULL,
    "installationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "disabledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mobile_push_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mobile_push_deliveries" (
    "id" TEXT NOT NULL,
    "notificationId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMP(3),
    "ticketId" TEXT,
    "lastErrorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mobile_push_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mobile_push_devices_installationId_key" ON "mobile_push_devices"("installationId");

-- CreateIndex
CREATE UNIQUE INDEX "mobile_push_devices_token_key" ON "mobile_push_devices"("token");

-- CreateIndex
CREATE INDEX "mobile_push_devices_userId_disabledAt_idx" ON "mobile_push_devices"("userId", "disabledAt");

-- CreateIndex
CREATE INDEX "mobile_push_devices_sessionId_idx" ON "mobile_push_devices"("sessionId");

-- CreateIndex
CREATE INDEX "mobile_push_deliveries_status_nextAttemptAt_idx" ON "mobile_push_deliveries"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "mobile_push_deliveries_notificationId_deviceId_key" ON "mobile_push_deliveries"("notificationId", "deviceId");

-- CreateIndex
CREATE INDEX "notifications_pushPending_createdAt_idx" ON "notifications"("pushPending", "createdAt");

-- AddForeignKey
ALTER TABLE "mobile_push_devices" ADD CONSTRAINT "mobile_push_devices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mobile_push_devices" ADD CONSTRAINT "mobile_push_devices_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "MobileSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mobile_push_deliveries" ADD CONSTRAINT "mobile_push_deliveries_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mobile_push_deliveries" ADD CONSTRAINT "mobile_push_deliveries_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "mobile_push_devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
