-- CreateEnum
CREATE TYPE "ServiceType" AS ENUM ('RECURRING', 'YEARLY', 'ONE_OFF');

-- CreateEnum
CREATE TYPE "TaxPeriodType" AS ENUM ('MONTHLY', 'QUARTERLY', 'FLEXIBLE', 'YEARLY', 'NONE');

-- AlterTable
ALTER TABLE "service_catalog" ADD COLUMN     "serviceType" "ServiceType" NOT NULL DEFAULT 'RECURRING',
ADD COLUMN     "taxPeriodType" "TaxPeriodType" NOT NULL DEFAULT 'FLEXIBLE',
ALTER COLUMN "category" SET DEFAULT 'KE_TOAN_THUE',
ALTER COLUMN "unit" SET DEFAULT 'Tháng';
