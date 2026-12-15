-- AlterTable
ALTER TABLE "contracts" ADD COLUMN     "sourceLeadId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "contracts_sourceLeadId_key" ON "contracts"("sourceLeadId");

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_sourceLeadId_fkey" FOREIGN KEY ("sourceLeadId") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

