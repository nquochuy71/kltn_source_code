-- CreateTable
CREATE TABLE "ai_dynamic_tools" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "sqlTemplate" TEXT NOT NULL,
    "parametersSchema" JSONB NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "usageCount" INTEGER NOT NULL DEFAULT 0,
    "lastUsedAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_dynamic_tools_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_dynamic_tools_name_key" ON "ai_dynamic_tools"("name");

-- CreateIndex
CREATE INDEX "ai_dynamic_tools_domain_isEnabled_idx" ON "ai_dynamic_tools"("domain", "isEnabled");

-- CreateIndex
CREATE INDEX "ai_dynamic_tools_name_idx" ON "ai_dynamic_tools"("name");
