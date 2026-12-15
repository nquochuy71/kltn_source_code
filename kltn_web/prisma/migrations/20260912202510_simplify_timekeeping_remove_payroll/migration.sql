/*
  Warnings:

  - You are about to drop the column `customerLocations` on the `timekeeping_settings` table. All the data in the column will be lost.
  - You are about to drop the column `gpsLocations` on the `timekeeping_settings` table. All the data in the column will be lost.
  - You are about to drop the column `strictGps` on the `timekeeping_settings` table. All the data in the column will be lost.
  - You are about to drop the `payrolls` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "payrolls" DROP CONSTRAINT "payrolls_approvedById_fkey";

-- DropForeignKey
ALTER TABLE "payrolls" DROP CONSTRAINT "payrolls_userId_fkey";

-- AlterTable
ALTER TABLE "timekeeping_settings" DROP COLUMN "customerLocations",
DROP COLUMN "gpsLocations",
DROP COLUMN "strictGps",
ADD COLUMN     "officeAddress" TEXT,
ADD COLUMN     "officeLatitude" DOUBLE PRECISION,
ADD COLUMN     "officeLongitude" DOUBLE PRECISION,
ADD COLUMN     "officeName" TEXT NOT NULL DEFAULT 'Trụ sở chính',
ADD COLUMN     "officeRadiusMeters" INTEGER NOT NULL DEFAULT 200;

-- DropTable
DROP TABLE "payrolls";

-- DropEnum
DROP TYPE "PayrollStatus";
