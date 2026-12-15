-- AlterEnum
ALTER TYPE "InvoiceStatus" ADD VALUE 'POSTED';

-- AlterTable
ALTER TABLE "invoices" ALTER COLUMN "status" SET DEFAULT 'DRAFT';
