-- CreateEnum
CREATE TYPE "CustomFieldEntityType" AS ENUM ('CUSTOMER', 'CONTRACT', 'LEAD', 'TASK', 'SOP_STEP', 'USER');

-- CreateEnum
CREATE TYPE "CustomFieldType" AS ENUM ('TEXT', 'NUMBER', 'DATE', 'SELECT', 'BOOLEAN', 'MULTI_SELECT');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('TODO', 'IN_PROGRESS', 'WAITING_DOCS', 'REVIEW', 'STUCK', 'DONE', 'SUBMITTED');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'SENT', 'PARTIAL', 'PAID', 'OVERDUE');

-- CreateEnum
CREATE TYPE "PaymentLedgerKind" AS ENUM ('PAYMENT', 'PREPAID', 'REVERSAL');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "customFields" JSONB;

-- AlterTable
ALTER TABLE "contract_service_items" ADD COLUMN     "serviceCatalogId" TEXT;

-- AlterTable
ALTER TABLE "contracts" ADD COLUMN     "customFields" JSONB;

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "customFields" JSONB;

-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "customFields" JSONB;

-- AlterTable
ALTER TABLE "service_catalog" ADD COLUMN     "billingCycles" TEXT[] DEFAULT ARRAY['THANG']::TEXT[],
ADD COLUMN     "commissionAmount" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "commissionPercent" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "costPrice" BIGINT,
ADD COLUMN     "disabledStageIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "disabledTemplateIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "taskCategoryId" TEXT,
ADD COLUMN     "vatPercent" INTEGER NOT NULL DEFAULT 8;

-- CreateTable
CREATE TABLE "customer_services" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "serviceCatalogId" TEXT NOT NULL,
    "billingCycle" TEXT NOT NULL DEFAULT 'THANG',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "managerId" TEXT,
    "assigneeId" TEXT,
    "reviewerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_field_definitions" (
    "id" TEXT NOT NULL,
    "entityType" "CustomFieldEntityType" NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "fieldLabel" TEXT NOT NULL,
    "fieldType" "CustomFieldType" NOT NULL DEFAULT 'TEXT',
    "options" TEXT,
    "isRequired" BOOLEAN NOT NULL DEFAULT false,
    "defaultValue" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "custom_field_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_categories" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "task_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_stages" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "categoryId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "task_stages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_templates" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "groupCode" TEXT NOT NULL,
    "stageId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "isRequiredDefault" BOOLEAN NOT NULL DEFAULT true,
    "isGate" BOOLEAN NOT NULL DEFAULT false,
    "benchmarkHours" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "prerequisiteId" TEXT,
    "appliesWhen" TEXT NOT NULL DEFAULT 'always',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "task_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_task_configs" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "customBenchmarkHours" DOUBLE PRECISION,
    "frequency" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "client_task_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tasks" (
    "id" TEXT NOT NULL,
    "customerId" TEXT,
    "title" TEXT NOT NULL,
    "type" TEXT,
    "period" TEXT,
    "status" "TaskStatus" NOT NULL DEFAULT 'TODO',
    "taxKind" TEXT,
    "receiptNo" TEXT,
    "serviceItemId" TEXT,
    "templateId" TEXT,
    "stageId" TEXT,
    "categoryId" TEXT,
    "templateCode" TEXT,
    "phase" INTEGER,
    "groupCode" TEXT,
    "benchmarkHours" DOUBLE PRECISION,
    "startedAt" TIMESTAMP(3),
    "actualHours" DOUBLE PRECISION,
    "reviewerId" TEXT,
    "stuckNote" TEXT,
    "stuckAt" TIMESTAMP(3),
    "stuckLevel" TEXT,
    "stuckRemindedAt" TIMESTAMP(3),
    "resolutionNote" TEXT,
    "waitNote" TEXT,
    "waitStartedAt" TIMESTAMP(3),
    "pausedSeconds" INTEGER NOT NULL DEFAULT 0,
    "pausedAt" TIMESTAMP(3),
    "autoPaused" BOOLEAN NOT NULL DEFAULT false,
    "hoursCapped" BOOLEAN NOT NULL DEFAULT false,
    "revertedAt" TIMESTAMP(3),
    "revertReason" TEXT,
    "revertedById" TEXT,
    "parentTaskId" TEXT,
    "managerId" TEXT,
    "assigneeId" TEXT,
    "executorId" TEXT,
    "dueAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "note" TEXT,
    "customFields" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_checklist_items" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "dueAt" TIMESTAMP(3),
    "catalogItemId" TEXT,
    "customerId" TEXT,

    CONSTRAINT "task_checklist_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_reverts" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "revertedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revertReason" TEXT,
    "revertedById" TEXT,

    CONSTRAINT "task_reverts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "contractId" TEXT,
    "number" TEXT,
    "amount" BIGINT NOT NULL DEFAULT 0,
    "paidAmount" BIGINT NOT NULL DEFAULT 0,
    "issueDate" TIMESTAMP(3) NOT NULL,
    "dueDate" TIMESTAMP(3),
    "paidDate" TIMESTAMP(3),
    "status" "InvoiceStatus" NOT NULL DEFAULT 'SENT',
    "period" TEXT,
    "vatPercent" DOUBLE PRECISION,
    "note" TEXT,
    "isOpening" BOOLEAN NOT NULL DEFAULT false,
    "referenceCode" TEXT,
    "parentInvoiceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_ledgers" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT,
    "customerId" TEXT NOT NULL,
    "paidDate" TIMESTAMP(3) NOT NULL,
    "amount" BIGINT NOT NULL DEFAULT 0,
    "period" TEXT NOT NULL,
    "commissionAmount" BIGINT NOT NULL DEFAULT 0,
    "kind" "PaymentLedgerKind" NOT NULL DEFAULT 'PAYMENT',
    "note" TEXT,
    "recordedById" TEXT,
    "reversedById" TEXT,
    "reversalReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "payment_ledgers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customer_services_customerId_idx" ON "customer_services"("customerId");

-- CreateIndex
CREATE INDEX "customer_services_serviceCatalogId_idx" ON "customer_services"("serviceCatalogId");

-- CreateIndex
CREATE UNIQUE INDEX "customer_services_customerId_serviceCatalogId_key" ON "customer_services"("customerId", "serviceCatalogId");

-- CreateIndex
CREATE INDEX "custom_field_definitions_entityType_active_idx" ON "custom_field_definitions"("entityType", "active");

-- CreateIndex
CREATE UNIQUE INDEX "custom_field_definitions_entityType_fieldKey_key" ON "custom_field_definitions"("entityType", "fieldKey");

-- CreateIndex
CREATE UNIQUE INDEX "task_categories_code_key" ON "task_categories"("code");

-- CreateIndex
CREATE INDEX "task_stages_categoryId_idx" ON "task_stages"("categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "task_templates_code_key" ON "task_templates"("code");

-- CreateIndex
CREATE INDEX "task_templates_stageId_idx" ON "task_templates"("stageId");

-- CreateIndex
CREATE INDEX "task_templates_categoryId_idx" ON "task_templates"("categoryId");

-- CreateIndex
CREATE INDEX "task_templates_groupCode_idx" ON "task_templates"("groupCode");

-- CreateIndex
CREATE INDEX "client_task_configs_customerId_idx" ON "client_task_configs"("customerId");

-- CreateIndex
CREATE INDEX "client_task_configs_templateId_idx" ON "client_task_configs"("templateId");

-- CreateIndex
CREATE UNIQUE INDEX "client_task_configs_customerId_templateId_key" ON "client_task_configs"("customerId", "templateId");

-- CreateIndex
CREATE INDEX "tasks_customerId_idx" ON "tasks"("customerId");

-- CreateIndex
CREATE INDEX "tasks_managerId_idx" ON "tasks"("managerId");

-- CreateIndex
CREATE INDEX "tasks_assigneeId_idx" ON "tasks"("assigneeId");

-- CreateIndex
CREATE INDEX "tasks_executorId_idx" ON "tasks"("executorId");

-- CreateIndex
CREATE INDEX "tasks_reviewerId_idx" ON "tasks"("reviewerId");

-- CreateIndex
CREATE INDEX "tasks_status_idx" ON "tasks"("status");

-- CreateIndex
CREATE INDEX "tasks_parentTaskId_idx" ON "tasks"("parentTaskId");

-- CreateIndex
CREATE INDEX "tasks_templateId_idx" ON "tasks"("templateId");

-- CreateIndex
CREATE INDEX "tasks_stageId_idx" ON "tasks"("stageId");

-- CreateIndex
CREATE INDEX "tasks_categoryId_idx" ON "tasks"("categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "tasks_customerId_taxKind_period_key" ON "tasks"("customerId", "taxKind", "period");

-- CreateIndex
CREATE UNIQUE INDEX "tasks_customerId_serviceItemId_period_key" ON "tasks"("customerId", "serviceItemId", "period");

-- CreateIndex
CREATE UNIQUE INDEX "tasks_customerId_templateId_period_key" ON "tasks"("customerId", "templateId", "period");

-- CreateIndex
CREATE INDEX "task_checklist_items_taskId_idx" ON "task_checklist_items"("taskId");

-- CreateIndex
CREATE INDEX "task_checklist_items_customerId_idx" ON "task_checklist_items"("customerId");

-- CreateIndex
CREATE INDEX "task_reverts_taskId_idx" ON "task_reverts"("taskId");

-- CreateIndex
CREATE INDEX "invoices_customerId_idx" ON "invoices"("customerId");

-- CreateIndex
CREATE INDEX "invoices_contractId_idx" ON "invoices"("contractId");

-- CreateIndex
CREATE INDEX "invoices_status_idx" ON "invoices"("status");

-- CreateIndex
CREATE INDEX "invoices_parentInvoiceId_idx" ON "invoices"("parentInvoiceId");

-- CreateIndex
CREATE INDEX "invoices_referenceCode_idx" ON "invoices"("referenceCode");

-- CreateIndex
CREATE INDEX "payment_ledgers_period_idx" ON "payment_ledgers"("period");

-- CreateIndex
CREATE INDEX "payment_ledgers_invoiceId_idx" ON "payment_ledgers"("invoiceId");

-- CreateIndex
CREATE INDEX "payment_ledgers_customerId_idx" ON "payment_ledgers"("customerId");

-- CreateIndex
CREATE INDEX "contract_service_items_serviceCatalogId_idx" ON "contract_service_items"("serviceCatalogId");

-- CreateIndex
CREATE INDEX "service_catalog_taskCategoryId_idx" ON "service_catalog"("taskCategoryId");

-- AddForeignKey
ALTER TABLE "contract_service_items" ADD CONSTRAINT "contract_service_items_serviceCatalogId_fkey" FOREIGN KEY ("serviceCatalogId") REFERENCES "service_catalog"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_catalog" ADD CONSTRAINT "service_catalog_taskCategoryId_fkey" FOREIGN KEY ("taskCategoryId") REFERENCES "task_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_services" ADD CONSTRAINT "customer_services_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_services" ADD CONSTRAINT "customer_services_serviceCatalogId_fkey" FOREIGN KEY ("serviceCatalogId") REFERENCES "service_catalog"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_stages" ADD CONSTRAINT "task_stages_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "task_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_templates" ADD CONSTRAINT "task_templates_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "task_stages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_templates" ADD CONSTRAINT "task_templates_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "task_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_task_configs" ADD CONSTRAINT "client_task_configs_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_task_configs" ADD CONSTRAINT "client_task_configs_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "task_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "task_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "task_stages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "task_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_parentTaskId_fkey" FOREIGN KEY ("parentTaskId") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_executorId_fkey" FOREIGN KEY ("executorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_checklist_items" ADD CONSTRAINT "task_checklist_items_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_checklist_items" ADD CONSTRAINT "task_checklist_items_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_reverts" ADD CONSTRAINT "task_reverts_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_parentInvoiceId_fkey" FOREIGN KEY ("parentInvoiceId") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_ledgers" ADD CONSTRAINT "payment_ledgers_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_ledgers" ADD CONSTRAINT "payment_ledgers_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_ledgers" ADD CONSTRAINT "payment_ledgers_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
