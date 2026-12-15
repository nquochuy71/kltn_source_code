/*
  Warnings:

  - You are about to drop the column `servicePackage` on the `customers` table. All the data in the column will be lost.
  - A unique constraint covering the columns `[customerId,taskKind,period]` on the table `tasks` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "CustomerType" AS ENUM ('ENTERPRISE', 'INDIVIDUAL', 'HOUSEHOLD');

-- DropIndex
DROP INDEX "tasks_customerId_taxKind_period_key";

-- AlterTable
ALTER TABLE "contacts" ADD COLUMN     "customFields" JSONB,
ADD COLUMN     "department" TEXT;

-- AlterTable
ALTER TABLE "contracts" ADD COLUMN     "currency" TEXT DEFAULT 'VND',
ADD COLUMN     "documentTemplate" TEXT,
ADD COLUMN     "taxLabel" TEXT DEFAULT 'VAT',
ADD COLUMN     "taxPercent" INTEGER,
ALTER COLUMN "dhpRep" DROP DEFAULT,
ALTER COLUMN "dhpRepTitle" DROP DEFAULT;

-- AlterTable
ALTER TABLE "customer_services" ADD COLUMN     "endDate" TIMESTAMP(3),
ADD COLUMN     "negotiatedPrice" BIGINT,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "startDate" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "customers" DROP COLUMN "servicePackage",
ADD COLUMN     "clientNote" TEXT,
ADD COLUMN     "customerType" "CustomerType" NOT NULL DEFAULT 'ENTERPRISE',
ADD COLUMN     "identityCard" TEXT,
ADD COLUMN     "industry" TEXT,
ALTER COLUMN "taxCode" DROP NOT NULL;

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "currency" TEXT DEFAULT 'VND',
ADD COLUMN     "invoiceType" TEXT DEFAULT 'SERVICE';

-- AlterTable
ALTER TABLE "lead_items" ADD COLUMN     "billingType" TEXT DEFAULT 'ONEOFF',
ADD COLUMN     "discountPercent" DOUBLE PRECISION DEFAULT 0,
ADD COLUMN     "vatPercent" DOUBLE PRECISION DEFAULT 0;

-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "linkedCustomerId" TEXT,
ADD COLUMN     "lostReason" TEXT,
ADD COLUMN     "probability" INTEGER;

-- AlterTable
ALTER TABLE "service_catalog" ADD COLUMN     "currency" TEXT DEFAULT 'VND',
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "referenceNo" TEXT,
ADD COLUMN     "taskKind" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "tasks_customerId_taskKind_period_key" ON "tasks"("customerId", "taskKind", "period");

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_linkedCustomerId_fkey" FOREIGN KEY ("linkedCustomerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
