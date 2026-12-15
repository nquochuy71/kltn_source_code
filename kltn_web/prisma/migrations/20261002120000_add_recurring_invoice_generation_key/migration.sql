-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "generationKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "invoices_generationKey_key" ON "invoices"("generationKey");
