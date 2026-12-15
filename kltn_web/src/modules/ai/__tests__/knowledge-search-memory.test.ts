import { describe, expect, it } from "vitest";
import { KnowledgeSearchMemory } from "../knowledge-search-memory";

const result = (chunkId = "clause-one", content = "Synthetic evidence") => ({ results: [{ documentId: "doc", chunkId, content }] });
function read(memory: KnowledgeSearchMemory, budget?: number) { return JSON.parse(memory.toPrompt(budget).split("\n")[1]); }
describe("per-turn knowledge search journal", () => {
  it("shows query, outcome and repeats without copying source text or old answers", () => {
    const memory = new KnowledgeSearchMemory();
    memory.record({ query: "  Nguyên tắc   hóa đơn " }, result());
    expect(read(memory).searches[0]).toMatchObject({ query: "Nguyên tắc hóa đơn", attempts: 1, status: "found", resultCount: 1, newEvidenceCount: 1 });
    memory.record({ query: "nguyên tắc hóa đơn" }, result());
    expect(read(memory).searches).toHaveLength(1);
    expect(read(memory).searches[0]).toMatchObject({ attempts: 2, newEvidenceCount: 0 });
    expect(memory.toPrompt()).not.toContain("Synthetic evidence");
  });
  it("keeps global and document-filtered searches distinct and canonicalizes filter order", () => {
    const memory = new KnowledgeSearchMemory();
    memory.record({ query: "same" }, result());
    memory.record({ query: "same", documentIds: ["b", "a", "b"] }, result());
    memory.record({ query: "same", documentIds: ["a", "b"] }, result());
    expect(read(memory).searches).toHaveLength(2);
    expect(read(memory).searches[0]).toMatchObject({ documentIds: ["a", "b"], attempts: 2 });
  });
  it("distinguishes failed arguments, empty results and a changed clause at the same ID", () => {
    const memory = new KnowledgeSearchMemory();
    memory.record({ query: "first" }, result());
    memory.record({ query: "first" }, result("clause-one", "Changed content"));
    expect(read(memory).searches[0].newEvidenceCount).toBe(1);
    memory.record({ query: "empty" }, { results: [] });
    expect(read(memory).searches[0]).toMatchObject({ status: "empty", newEvidenceCount: 0 });
    memory.record({ query: "invalid" }, { error: "Use query and documentIds", results: result().results });
    expect(read(memory).searches[0]).toMatchObject({ status: "error", resultCount: 0, error: "Use query and documentIds" });
  });
  it("bounds prompt metadata by whole entries without restricting tool calls", () => {
    const memory = new KnowledgeSearchMemory();
    for (let index = 0; index < 100; index++) memory.record({ query: `Query ${index}` }, result(`chunk-${index}`));
    const compact = read(memory, 400);
    expect(compact.searches[0].query).toBe("Query 99");
    expect(compact.omittedSearches).toBeGreaterThan(0);
    expect(compact.searches.length + compact.omittedSearches).toBe(100);
    memory.record({ query: "new query after 100" }, result("later"));
    expect(read(memory).searches[0].query).toBe("new query after 100");
  });
  it("does not share previous users'/turns' queries", () => {
    const first = new KnowledgeSearchMemory(); first.record({ query: "owned query" }, result());
    expect(read(new KnowledgeSearchMemory()).searches).toEqual([]);
  });
});
