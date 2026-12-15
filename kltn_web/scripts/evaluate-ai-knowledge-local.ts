// Live DB integration smoke: synthetic documents only; no cloud/LLM requests.
// Explicit opt-in, clean up only the exact synthetic IDs created by this run.
import { randomUUID } from "node:crypto";
import { prisma } from "../src/lib/db";
import { importManagedKnowledge, getManagedKnowledge, indexManagedKnowledge, archiveManagedKnowledge, KnowledgeDuplicateError } from "../src/modules/ai/knowledge-management";
import { databaseKnowledgeRetriever } from "../src/modules/ai/retrieval";
import type { AiAccessContext } from "../src/modules/ai/permissions";

async function main() {
  if (!process.argv.includes("--write-demo")) throw new Error("Use --write-demo to create and clean up synthetic knowledge documents.");
  const curator = await prisma.user.findFirst({ where: { role: "CEO", active: true, deletedAt: null }, select: { id: true } });
  if (!curator) throw new Error("No active demo CEO account is available for the authorized knowledge smoke.");
  const marker = `KB-SMOKE-${randomUUID()}`;
  const ids: string[] = [];
  const access: AiAccessContext = { userId: curator.id, role: "CEO", permissions: new Set(), allowedDomains: new Set(["system", "knowledge"]) };
  const body = { title: marker,
    contentText: `${marker}\nQuy trình dịch vụ kiểm thử bằng dữ liệu giả. Bước 1: chọn khách hàng thử nghiệm. Bước 2: lưu hóa đơn nháp. Không sử dụng dữ liệu thật.`,
  };
  const assert = (passed: boolean, phase: string) => {
    if (!passed) throw new Error(`FAIL ${phase}`);
    process.stdout.write(`PASS ${phase}\n`);
  };
  const search = async () => databaseKnowledgeRetriever.search({ query: marker, access, embeddingProvider: "LOCAL", limit: 5 });
  const sourceVisible = (results: Awaited<ReturnType<typeof search>>, id: string) => results.some((item) => item.source.reference === `doc-${id}`);
  try {
    const draft = await importManagedKnowledge(curator.id, body);
    ids.push(draft.documentId);
    assert(draft.status === "DRAFT" && !sourceVisible(await search(), draft.documentId), "draft-not-retrievable");
    let duplicateBlocked = false;
    try { await importManagedKnowledge(curator.id, { ...body, title: `${marker} renamed`, contentText: body.contentText.replace(/ /g, "  ") }); }
    catch (error) { duplicateBlocked = error instanceof KnowledgeDuplicateError; }
    assert(duplicateBlocked, "normalized-content-duplicate-blocked");
    const fileSource = `${marker}-FILE\nHướng dẫn lập hóa đơn giả: chọn khách hàng mẫu, kiểm tra thông tin và lưu nháp.`;
    const uploaded = await importManagedKnowledge(curator.id, { ...body, title: `${marker}-file`, contentText: undefined }, new File([fileSource], "knowledge-smoke.txt"));
    ids.push(uploaded.documentId);
    const uploadedDetail = await getManagedKnowledge(curator.id, uploaded.documentId);
    assert(uploadedDetail.document.sourceFileName === "knowledge-smoke.txt" && uploadedDetail.document.contentText.includes(fileSource), "file-parser-and-draft-metadata");
    let renamedBlocked = false;
    try { await importManagedKnowledge(curator.id, { ...body, title: `${marker}-renamed-file`, contentText: undefined }, new File([fileSource], "renamed-smoke.txt")); }
    catch (error) { renamedBlocked = error instanceof KnowledgeDuplicateError; }
    assert(renamedBlocked, "renamed-file-duplicate-blocked");
    await indexManagedKnowledge(curator.id, draft.documentId);
    assert(sourceVisible(await search(), draft.documentId), "published-source-retrievable-local");
    const revision = await importManagedKnowledge(curator.id, { ...body, supersedesId: draft.documentId,
      contentText: `${body.contentText}\nPhiên bản 2: bổ sung bước kiểm tra người lập trước khi xác nhận.`,
    });
    ids.push(revision.documentId);
    assert(sourceVisible(await search(), draft.documentId) && !sourceVisible(await search(), revision.documentId), "old-source-visible-while-revision-draft");
    await indexManagedKnowledge(curator.id, revision.documentId);
    const afterReplace = await search();
    const old = await getManagedKnowledge(curator.id, draft.documentId);
    assert(old.document.status === "ARCHIVED" && !sourceVisible(afterReplace, draft.documentId) && sourceVisible(afterReplace, revision.documentId), "revision-replaces-old-atomically");
    await archiveManagedKnowledge(curator.id, revision.documentId);
    assert(!sourceVisible(await search(), revision.documentId), "archived-source-not-retrievable");
  } finally {
    // Only our generated IDs AND exact run marker; no seed or user document matches.
    if (ids.length) {
      const removed = await prisma.aiKnowledgeDocument.deleteMany({ where: { id: { in: ids }, title: { startsWith: marker } } });
      process.stdout.write(`Cleaned ${removed.count} synthetic documents from this run; audit IDs retained.\n`);
    }
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : "Knowledge smoke failed"}\n`);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
