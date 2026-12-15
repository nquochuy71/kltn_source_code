-- CreateTable
CREATE TABLE "customer_status_histories" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "fromStatus" "ServiceStatus" NOT NULL,
    "toStatus" "ServiceStatus" NOT NULL,
    "effectiveDate" TIMESTAMP(3) NOT NULL,
    "pausedUntil" TIMESTAMP(3),
    "pauseReminderAt" TIMESTAMP(3),
    "reasonCategory" TEXT,
    "reasonDetail" TEXT NOT NULL,
    "dissolutionRef" TEXT,
    "handoverChecklist" JSONB,
    "attachmentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "changedById" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_status_histories_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customer_status_histories_customerId_changedAt_idx" ON "customer_status_histories"("customerId", "changedAt");

-- AddForeignKey
ALTER TABLE "customer_status_histories" ADD CONSTRAINT "customer_status_histories_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_status_histories" ADD CONSTRAINT "customer_status_histories_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
