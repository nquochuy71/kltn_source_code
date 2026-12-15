/*
  Warnings:

  - The values [SENT,PARTIAL,PAID,OVERDUE] on the enum `InvoiceStatus` will be removed. If these variants are still used in the database, this will fail.

*/
-- AlterEnum
BEGIN;
-- Approved data migration: payment and lateness are now derived from amounts/due date.
-- Preserve draft documents, all monetary fields, dates and receipt history.
LOCK TABLE "invoices" IN ACCESS EXCLUSIVE MODE;
UPDATE "invoices"
SET "status" = 'POSTED'::"InvoiceStatus"
WHERE "status"::text IN ('SENT', 'PARTIAL', 'PAID', 'OVERDUE');
CREATE TYPE "InvoiceStatus_new" AS ENUM ('DRAFT', 'POSTED');
ALTER TABLE "invoices" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "invoices" ALTER COLUMN "status" TYPE "InvoiceStatus_new" USING ("status"::text::"InvoiceStatus_new");
ALTER TYPE "InvoiceStatus" RENAME TO "InvoiceStatus_old";
ALTER TYPE "InvoiceStatus_new" RENAME TO "InvoiceStatus";
DROP TYPE "InvoiceStatus_old";
ALTER TABLE "invoices" ALTER COLUMN "status" SET DEFAULT 'DRAFT';
COMMIT;
