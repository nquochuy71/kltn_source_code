/*
  Warnings:

  - You are about to drop the `internal_labor_contracts` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "internal_labor_contracts" DROP CONSTRAINT "internal_labor_contracts_userId_fkey";

-- DropTable
DROP TABLE "internal_labor_contracts";

-- DropEnum
DROP TYPE "ContractStatus";
