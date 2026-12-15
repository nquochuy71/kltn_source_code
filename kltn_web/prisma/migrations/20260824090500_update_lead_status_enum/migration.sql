-- AlterTable: Change column type temporarily to TEXT to perform mapping
ALTER TABLE "leads" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "leads" ALTER COLUMN "status" TYPE TEXT;

-- Update data mapping
UPDATE "leads" SET "status" = CASE "status"
  WHEN 'CONTACT' THEN 'NEW'
  WHEN 'VERIFIED' THEN 'QUALIFYING'
  WHEN 'DOC_COLLECTED' THEN 'QUALIFYING'
  WHEN 'CONSULTING' THEN 'QUALIFYING'
  WHEN 'QUOTING' THEN 'QUOTED'
  WHEN 'NEGOTIATING' THEN 'WAITING_SIGN'
  WHEN 'SIGNING' THEN 'WAITING_SIGN'
  WHEN 'DONE' THEN 'WON'
  WHEN 'CANCELLED' THEN 'LOST'
  ELSE 'NEW'
END;

-- Drop old enum
DROP TYPE "LeadStatus";

-- Create new enum
CREATE TYPE "LeadStatus" AS ENUM ('NEW', 'QUALIFYING', 'QUOTED', 'WAITING_SIGN', 'WON', 'LOST');

-- AlterTable: Cast status column to new LeadStatus enum and set default to NEW
ALTER TABLE "leads" ALTER COLUMN "status" TYPE "LeadStatus" USING "status"::"LeadStatus";
ALTER TABLE "leads" ALTER COLUMN "status" SET DEFAULT 'NEW';
