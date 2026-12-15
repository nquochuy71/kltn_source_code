-- CreateEnum
CREATE TYPE "MisaIssueStatus" AS ENUM ('PREVIEWED', 'PUBLISHING', 'UNKNOWN', 'ISSUED');

-- CreateTable
CREATE TABLE "misa_invoice_issues" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "accountKey" TEXT NOT NULL,
    "series" TEXT NOT NULL,
    "templateNo" TEXT NOT NULL,
    "status" "MisaIssueStatus" NOT NULL DEFAULT 'PREVIEWED',
    "payload" JSONB NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "previewedAt" TIMESTAMP(3),
    "attemptedAt" TIMESTAMP(3),
    "transactionId" TEXT,
    "invoiceNo" TEXT,
    "publishStatus" INTEGER,
    "sendTaxStatus" INTEGER,
    "invoiceCode" TEXT,
    "checkedAt" TIMESTAMP(3),
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "misa_invoice_issues_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "misa_invoice_issues_invoiceId_key" ON "misa_invoice_issues"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "misa_invoice_issues_transactionId_key" ON "misa_invoice_issues"("transactionId");

-- CreateIndex
CREATE INDEX "misa_invoice_issues_accountKey_series_status_idx" ON "misa_invoice_issues"("accountKey", "series", "status");

-- AddForeignKey
ALTER TABLE "misa_invoice_issues" ADD CONSTRAINT "misa_invoice_issues_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
