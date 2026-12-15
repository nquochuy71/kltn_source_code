-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "customerType" "CustomerType";

-- AlterTable
ALTER TABLE "payment_ledgers" ADD COLUMN     "customerType" "CustomerType";
