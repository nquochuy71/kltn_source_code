-- AlterTable
ALTER TABLE "service_catalog" ADD COLUMN     "commissionAmount" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "commissionPercent" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "payment_ledgers" ADD COLUMN     "commissionAmount" BIGINT NOT NULL DEFAULT 0;
