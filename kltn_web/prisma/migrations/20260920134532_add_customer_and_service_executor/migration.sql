-- AlterTable
ALTER TABLE "customer_services" ADD COLUMN     "executorId" TEXT;

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "executorId" TEXT;

-- CreateIndex
CREATE INDEX "customer_services_executorId_idx" ON "customer_services"("executorId");

-- CreateIndex
CREATE INDEX "customers_executorId_idx" ON "customers"("executorId");

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_executorId_fkey" FOREIGN KEY ("executorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_services" ADD CONSTRAINT "customer_services_executorId_fkey" FOREIGN KEY ("executorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
