-- AlterTable
ALTER TABLE "ai_knowledge_documents" ADD COLUMN     "accessDomain" TEXT,
ADD COLUMN     "allowedRoles" "Role"[] DEFAULT ARRAY[]::"Role"[],
ADD COLUMN     "requiredPermission" TEXT;

-- CreateIndex
CREATE INDEX "ai_knowledge_documents_accessDomain_idx" ON "ai_knowledge_documents"("accessDomain");

-- CreateIndex
CREATE INDEX "ai_knowledge_documents_requiredPermission_idx" ON "ai_knowledge_documents"("requiredPermission");
