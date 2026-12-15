import { PrismaClient } from "@prisma/client";
import type { EmbeddingProvider } from "../src/modules/ai/embedding";
import { seedAiKnowledge } from "../src/modules/ai/seed-knowledge";

const prisma = new PrismaClient();

async function main() {
  const providerArgument = process.argv.find((argument) => argument.startsWith("--providers="));
  const configuredProviders = providerArgument?.slice("--providers=".length)
    || process.env.AI_KNOWLEDGE_EMBEDDING_PROVIDERS
    || "";
  const providers = configuredProviders
    .split(",")
    .map((provider) => provider.trim().toUpperCase())
    .filter(Boolean);
  const allowedProviders = new Set<EmbeddingProvider>(["OPENAI", "GEMINI", "LOCAL", "OLLAMA"]);
  if (providers.some((provider) => !allowedProviders.has(provider as EmbeddingProvider))) {
    throw new Error("Embedding provider must be OPENAI, GEMINI, LOCAL, or OLLAMA.");
  }
  const embeddingProviders = providers as EmbeddingProvider[];

  console.log("🚀 Bắt đầu nạp dữ liệu tri thức Kế toán Thuế & SOP nội bộ vào Vector Knowledge Base...");
  if (embeddingProviders.length > 0) {
    console.log(`Embedding profiles: ${embeddingProviders.join(", ")}`);
  }
  const result = await seedAiKnowledge(
    prisma,
    embeddingProviders.length > 0 ? embeddingProviders : undefined,
  );
  console.log(`✅ Hoàn tất: Đã nạp thành công ${result.documentCount} tài liệu và tạo ${result.chunkCount} vector chunks!`);
}

main()
  .catch((error) => {
    console.error("❌ Lỗi khi nạp dữ liệu tri thức AI:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
