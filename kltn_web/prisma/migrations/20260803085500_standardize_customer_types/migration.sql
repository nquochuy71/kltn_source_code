-- 1. Drop default values temporarily
ALTER TABLE "customers" ALTER COLUMN "customerType" DROP DEFAULT;
ALTER TABLE "leads" ALTER COLUMN "customerType" DROP DEFAULT;

-- 2. Convert columns to text temporarily
ALTER TABLE "customers" ALTER COLUMN "customerType" TYPE text;
ALTER TABLE "leads" ALTER COLUMN "customerType" TYPE text;

-- 3. Update values to match the new enum variants
UPDATE "customers" SET "customerType" = 'DOANH_NGHIEP' WHERE "customerType" = 'ENTERPRISE';
UPDATE "customers" SET "customerType" = 'HO_KINH_DOANH' WHERE "customerType" = 'HOUSEHOLD';
UPDATE "customers" SET "customerType" = 'DOANH_NGHIEP' WHERE "customerType" = 'INDIVIDUAL' OR "customerType" = 'OTHER';

UPDATE "leads" SET "customerType" = 'DOANH_NGHIEP' WHERE "customerType" = 'ENTERPRISE';
UPDATE "leads" SET "customerType" = 'HO_KINH_DOANH' WHERE "customerType" = 'HOUSEHOLD';
UPDATE "leads" SET "customerType" = 'DOANH_NGHIEP' WHERE "customerType" = 'INDIVIDUAL' OR "customerType" = 'OTHER';

-- 4. Drop the old enum type
DROP TYPE "CustomerType";

-- 5. Create the new enum type
CREATE TYPE "CustomerType" AS ENUM ('DOANH_NGHIEP', 'HO_KINH_DOANH');

-- 6. Convert columns back to the new enum type
ALTER TABLE "customers" ALTER COLUMN "customerType" TYPE "CustomerType" USING ("customerType"::"CustomerType");
ALTER TABLE "leads" ALTER COLUMN "customerType" TYPE "CustomerType" USING ("customerType"::"CustomerType");

-- 7. Set default values
ALTER TABLE "customers" ALTER COLUMN "customerType" SET DEFAULT 'DOANH_NGHIEP';
ALTER TABLE "leads" ALTER COLUMN "customerType" SET DEFAULT 'DOANH_NGHIEP';
