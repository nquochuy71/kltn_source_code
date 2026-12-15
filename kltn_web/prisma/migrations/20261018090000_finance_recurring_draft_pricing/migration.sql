-- AlterTable
ALTER TABLE "contracts" ADD COLUMN     "recurringNetFee" BIGINT;

-- AlterTable
ALTER TABLE "invoices" ALTER COLUMN "issueDate" DROP NOT NULL;
