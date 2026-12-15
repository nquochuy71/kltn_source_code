-- CreateEnum
CREATE TYPE "FinancePaymentRequestStatus" AS ENUM ('OPEN', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BankTransferStatus" AS ENUM ('PENDING_MATCH', 'RECORDED', 'IGNORED');

-- CreateTable
CREATE TABLE "finance_payment_requests" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "invoiceAmount" BIGINT NOT NULL,
    "invoiceSentAt" TIMESTAMP(3),
    "bankName" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "status" "FinancePaymentRequestStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "finance_payment_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_transfer_transactions" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'SEPAY',
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "externalId" TEXT NOT NULL,
    "referenceCode" TEXT,
    "bankName" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "transferType" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "transactionDate" TIMESTAMP(3) NOT NULL,
    "status" "BankTransferStatus" NOT NULL DEFAULT 'PENDING_MATCH',
    "matchReason" TEXT,
    "paymentRequestId" TEXT,
    "paymentLedgerId" TEXT,
    "processedAt" TIMESTAMP(3),
    "reconciledById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bank_transfer_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "finance_payment_requests_code_key" ON "finance_payment_requests"("code");

-- CreateIndex
CREATE INDEX "finance_payment_requests_invoiceId_status_idx" ON "finance_payment_requests"("invoiceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "bank_transfer_transactions_paymentLedgerId_key" ON "bank_transfer_transactions"("paymentLedgerId");

-- CreateIndex
CREATE INDEX "bank_transfer_transactions_status_createdAt_idx" ON "bank_transfer_transactions"("status", "createdAt");

-- CreateIndex
CREATE INDEX "bank_transfer_transactions_accountNumber_transactionDate_idx" ON "bank_transfer_transactions"("accountNumber", "transactionDate");

-- CreateIndex
CREATE INDEX "bank_transfer_transactions_paymentRequestId_idx" ON "bank_transfer_transactions"("paymentRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "bank_transfer_transactions_provider_environment_externalId_key" ON "bank_transfer_transactions"("provider", "environment", "externalId");

-- AddForeignKey
ALTER TABLE "finance_payment_requests" ADD CONSTRAINT "finance_payment_requests_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_transfer_transactions" ADD CONSTRAINT "bank_transfer_transactions_paymentRequestId_fkey" FOREIGN KEY ("paymentRequestId") REFERENCES "finance_payment_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_transfer_transactions" ADD CONSTRAINT "bank_transfer_transactions_paymentLedgerId_fkey" FOREIGN KEY ("paymentLedgerId") REFERENCES "payment_ledgers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
