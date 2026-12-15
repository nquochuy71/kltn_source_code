-- AlterTable
ALTER TABLE "leave_requests" ALTER COLUMN "escalationAfterHours" SET DEFAULT 2,
ALTER COLUMN "escalationAfterHours" SET DATA TYPE DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "leave_type_settings" ALTER COLUMN "escalationAfterHours" SET DEFAULT 2,
ALTER COLUMN "escalationAfterHours" SET DATA TYPE DOUBLE PRECISION;
