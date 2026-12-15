-- CreateTable
CREATE TABLE "vat_demo_invoices" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vat_demo_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vat_demo_invoices_invoiceId_key" ON "vat_demo_invoices"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "vat_demo_invoices_number_key" ON "vat_demo_invoices"("number");

-- CreateIndex
CREATE INDEX "vat_demo_invoices_createdAt_idx" ON "vat_demo_invoices"("createdAt");

-- AddForeignKey
ALTER TABLE "vat_demo_invoices" ADD CONSTRAINT "vat_demo_invoices_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
