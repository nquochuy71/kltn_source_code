-- CreateEnum
CREATE TYPE "ServiceStatus" AS ENUM ('LEAD', 'REVIEWING', 'ACTIVE', 'PAUSED', 'CHURNED', 'DISSOLVED');

-- CreateEnum
CREATE TYPE "PipelineStage" AS ENUM ('TIEP_CAN', 'TU_VAN', 'BAO_GIA', 'DAM_PHAN', 'CHOT', 'ONBOARDING');

-- CreateEnum
CREATE TYPE "TaxPeriod" AS ENUM ('THANG', 'QUY');

-- CreateEnum
CREATE TYPE "AttachmentKind" AS ENUM ('CONTRACT', 'DOCUMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "ImportRowStatus" AS ENUM ('OK', 'NEEDS_REVIEW', 'ERROR');

-- CreateEnum
CREATE TYPE "CredentialType" AS ENUM ('TAX_PORTAL', 'EINVOICE', 'EINVOICE_LOOKUP', 'BHXH', 'BANK', 'ACCOUNTING_SW', 'OTHER');

-- CreateTable
CREATE TABLE "customers" (
    "id" TEXT NOT NULL,
    "referenceCode" TEXT,
    "fileCode" TEXT,
    "taxCode" VARCHAR(20) NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "charterCapital" BIGINT,
    "businessField" TEXT,
    "establishedAt" TIMESTAMP(3),
    "legalRepName" TEXT,
    "legalRepTitle" TEXT,
    "legalRepBirthday" TIMESTAMP(3),
    "serviceStatus" "ServiceStatus" NOT NULL DEFAULT 'LEAD',
    "pipelineStage" "PipelineStage",
    "taxPeriod" "TaxPeriod",
    "serviceYear" INTEGER,
    "serviceStartAt" TIMESTAMP(3),
    "statusChangedAt" TIMESTAMP(3),
    "statusEffectiveAt" TIMESTAMP(3),
    "pausedUntil" TIMESTAMP(3),
    "pauseReminderAt" TIMESTAMP(3),
    "taxOffice" TEXT,
    "scaleNote" TEXT,
    "assigneeId" TEXT,
    "managerId" TEXT,
    "reviewerId" TEXT,
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    "reviewNote" TEXT,
    "prepaidBalance" BIGINT NOT NULL DEFAULT 0,
    "paymentType" TEXT,
    "importRowId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contacts" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "name" TEXT,
    "title" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contracts" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "serviceType" TEXT,
    "fee" BIGINT,
    "billingCycle" TEXT,
    "effectiveAt" TIMESTAMP(3),
    "expireAt" TIMESTAMP(3),
    "status" TEXT DEFAULT 'DRAFT',
    "note" TEXT,
    "contractCode" TEXT,
    "contractType" TEXT NOT NULL DEFAULT 'DINH_KY',
    "docType" TEXT NOT NULL DEFAULT 'HOP_DONG',
    "templateKind" TEXT,
    "abbr" TEXT,
    "signedAt" TIMESTAMP(3),
    "nextReviewDate" TIMESTAMP(3),
    "terminationDate" TIMESTAMP(3),
    "serviceStartAt" TIMESTAMP(3),
    "serviceEndAt" TIMESTAMP(3),
    "employeeRange" TEXT,
    "customerRep" TEXT,
    "customerRepGender" TEXT,
    "customerRepTitle" TEXT,
    "partyAPhone" TEXT,
    "dhpEntity" TEXT,
    "dhpRep" TEXT DEFAULT 'Ông TRẦN MINH ĐẠT',
    "dhpRepTitle" TEXT DEFAULT 'Giám Đốc',
    "netFee" BIGINT,
    "vatPercent" INTEGER,
    "vatFee" BIGINT,
    "grossFee" BIGINT,
    "amountInWords" TEXT,
    "unlockEditable" BOOLEAN NOT NULL DEFAULT false,
    "parentContractId" TEXT,
    "accumulateToParent" BOOLEAN NOT NULL DEFAULT false,
    "refContractNo" TEXT,
    "refContractDate" TIMESTAMP(3),
    "addendumContent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_service_items" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT DEFAULT 'Tháng',
    "period" TEXT,
    "unitPrice" BIGINT NOT NULL DEFAULT 0,
    "amount" BIGINT NOT NULL DEFAULT 0,
    "oldUnitPrice" BIGINT,
    "oldVatPercent" INTEGER,
    "newVatPercent" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_service_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_batches" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "okCount" INTEGER NOT NULL DEFAULT 0,
    "reviewCount" INTEGER NOT NULL DEFAULT 0,
    "errorCount" INTEGER NOT NULL DEFAULT 0,
    "dryRun" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_rows" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "status" "ImportRowStatus" NOT NULL DEFAULT 'OK',
    "rawData" TEXT,
    "message" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attachments" (
    "id" TEXT NOT NULL,
    "customerId" TEXT,
    "contractId" TEXT,
    "kind" "AttachmentKind" NOT NULL,
    "uploadedById" TEXT,
    "originalName" TEXT NOT NULL,
    "storageKey" TEXT,
    "contentType" TEXT,
    "size" INTEGER,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "detail" TEXT,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "customers_importRowId_key" ON "customers"("importRowId");

-- CreateIndex
CREATE INDEX "customers_taxCode_idx" ON "customers"("taxCode");

-- CreateIndex
CREATE INDEX "customers_serviceStatus_idx" ON "customers"("serviceStatus");

-- CreateIndex
CREATE INDEX "customers_assigneeId_idx" ON "customers"("assigneeId");

-- CreateIndex
CREATE INDEX "customers_managerId_idx" ON "customers"("managerId");

-- CreateIndex
CREATE INDEX "contacts_customerId_idx" ON "contacts"("customerId");

-- CreateIndex
CREATE INDEX "contracts_customerId_idx" ON "contracts"("customerId");

-- CreateIndex
CREATE INDEX "contracts_status_idx" ON "contracts"("status");

-- CreateIndex
CREATE INDEX "contracts_parentContractId_idx" ON "contracts"("parentContractId");

-- CreateIndex
CREATE INDEX "contract_service_items_contractId_idx" ON "contract_service_items"("contractId");

-- CreateIndex
CREATE INDEX "import_rows_batchId_idx" ON "import_rows"("batchId");

-- CreateIndex
CREATE INDEX "import_rows_status_idx" ON "import_rows"("status");

-- CreateIndex
CREATE INDEX "attachments_customerId_idx" ON "attachments"("customerId");

-- CreateIndex
CREATE INDEX "attachments_contractId_idx" ON "attachments"("contractId");

-- CreateIndex
CREATE INDEX "attachments_uploadedById_idx" ON "attachments"("uploadedById");

-- CreateIndex
CREATE INDEX "audit_logs_entityType_entityId_idx" ON "audit_logs"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "audit_logs_userId_idx" ON "audit_logs"("userId");

-- CreateIndex
CREATE INDEX "audit_logs_action_idx" ON "audit_logs"("action");

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_importRowId_fkey" FOREIGN KEY ("importRowId") REFERENCES "import_rows"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_parentContractId_fkey" FOREIGN KEY ("parentContractId") REFERENCES "contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_service_items" ADD CONSTRAINT "contract_service_items_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "import_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
