-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "riskFlag" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "servicePackage" TEXT;
