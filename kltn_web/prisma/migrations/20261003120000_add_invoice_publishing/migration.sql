-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "sentAt" TIMESTAMP(3),
ADD COLUMN     "sentById" TEXT;

-- CreateIndex
CREATE INDEX "invoices_sentById_idx" ON "invoices"("sentById");

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
