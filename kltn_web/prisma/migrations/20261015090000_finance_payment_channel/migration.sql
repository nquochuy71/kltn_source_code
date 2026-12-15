-- CreateEnum
CREATE TYPE "PaymentChannel" AS ENUM ('CASH', 'BANK_TRANSFER');

-- AlterTable
ALTER TABLE "payment_ledgers" ADD COLUMN     "paymentChannel" "PaymentChannel";
