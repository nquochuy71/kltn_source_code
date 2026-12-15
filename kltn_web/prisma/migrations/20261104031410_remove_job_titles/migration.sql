-- DropForeignKey
ALTER TABLE "User" DROP CONSTRAINT "User_jobTitleId_fkey";

-- AlterTable
ALTER TABLE "User" DROP COLUMN "jobTitleId";

-- DropTable
DROP TABLE "job_titles";
