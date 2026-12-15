-- AlterTable
ALTER TABLE "payment_ledgers" DROP COLUMN "commissionAmount";

-- AlterTable
ALTER TABLE "service_catalog" DROP COLUMN "commissionAmount",
DROP COLUMN "commissionPercent";
