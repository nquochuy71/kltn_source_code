-- CreateEnum
CREATE TYPE "LeadStatus" AS ENUM ('CONTACT', 'CONSULTING', 'QUOTING', 'NEGOTIATING', 'DONE', 'CANCELLED');

-- CreateTable
CREATE TABLE "service_catalog" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'CNTT',
    "description" TEXT,
    "basePrice" BIGINT NOT NULL DEFAULT 0,
    "unit" TEXT DEFAULT 'Gói',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_catalog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leads" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "companyName" TEXT,
    "taxCode" TEXT,
    "contactName" TEXT,
    "contactPhone" TEXT,
    "contactEmail" TEXT,
    "value" BIGINT NOT NULL DEFAULT 0,
    "status" "LeadStatus" NOT NULL DEFAULT 'CONTACT',
    "assigneeId" TEXT,
    "source" TEXT DEFAULT 'Truyền thống',
    "note" TEXT,
    "expectedCloseDate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_items" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "serviceCatalogId" TEXT,
    "serviceName" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPrice" BIGINT NOT NULL DEFAULT 0,
    "amount" BIGINT NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "service_catalog_code_key" ON "service_catalog"("code");

-- CreateIndex
CREATE INDEX "service_catalog_category_idx" ON "service_catalog"("category");

-- CreateIndex
CREATE INDEX "service_catalog_active_idx" ON "service_catalog"("active");

-- CreateIndex
CREATE INDEX "leads_status_idx" ON "leads"("status");

-- CreateIndex
CREATE INDEX "leads_assigneeId_idx" ON "leads"("assigneeId");

-- CreateIndex
CREATE INDEX "lead_items_leadId_idx" ON "lead_items"("leadId");

-- CreateIndex
CREATE INDEX "lead_items_serviceCatalogId_idx" ON "lead_items"("serviceCatalogId");

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_items" ADD CONSTRAINT "lead_items_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_items" ADD CONSTRAINT "lead_items_serviceCatalogId_fkey" FOREIGN KEY ("serviceCatalogId") REFERENCES "service_catalog"("id") ON DELETE SET NULL ON UPDATE CASCADE;
