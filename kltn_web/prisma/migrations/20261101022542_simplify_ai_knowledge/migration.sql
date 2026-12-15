-- DropIndex
DROP INDEX "ai_knowledge_documents_accessDomain_idx";

-- DropIndex
DROP INDEX "ai_knowledge_documents_category_idx";

-- DropIndex
DROP INDEX "ai_knowledge_documents_requiredPermission_idx";

-- AlterTable
ALTER TABLE "ai_knowledge_documents" DROP COLUMN "accessDomain",
DROP COLUMN "allowedRoles",
DROP COLUMN "category",
DROP COLUMN "effectiveFrom",
DROP COLUMN "effectiveTo",
DROP COLUMN "requiredPermission",
DROP COLUMN "reviewedById";
