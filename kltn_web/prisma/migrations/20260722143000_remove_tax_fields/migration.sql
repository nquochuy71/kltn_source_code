-- AlterTable
ALTER TABLE "customers" DROP COLUMN "taxPeriod",
DROP COLUMN "taxOffice",
DROP COLUMN "riskFlag";

-- DropEnum
DROP TYPE "TaxPeriod";
