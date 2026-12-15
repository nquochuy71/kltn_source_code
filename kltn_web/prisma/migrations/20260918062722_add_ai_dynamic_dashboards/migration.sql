-- CreateTable
CREATE TABLE "ai_dynamic_dashboards" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "domain" TEXT NOT NULL DEFAULT 'system',
    "layout" JSONB NOT NULL,
    "widgets" JSONB NOT NULL,
    "filters" JSONB,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "isFavorite" BOOLEAN NOT NULL DEFAULT false,
    "orderIndex" INTEGER NOT NULL DEFAULT 0,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_dynamic_dashboards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_dynamic_dashboards_slug_key" ON "ai_dynamic_dashboards"("slug");

-- CreateIndex
CREATE INDEX "ai_dynamic_dashboards_domain_isPublished_idx" ON "ai_dynamic_dashboards"("domain", "isPublished");

-- CreateIndex
CREATE INDEX "ai_dynamic_dashboards_slug_idx" ON "ai_dynamic_dashboards"("slug");
