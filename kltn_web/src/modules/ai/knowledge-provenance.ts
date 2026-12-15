import type { AiSource } from "./schema";

/** Inferred from existing server-owned document fields, never from model output. */
export function knowledgeSourceType(document: { sourceFileName?: string | null; createdById?: string | null }): NonNullable<AiSource["sourceType"]> {
  return document.sourceFileName ? "uploaded" : document.createdById ? "managed" : "reference";
}

/** A primary source and a reference summary are different evidence tiers.
 * Explicit document selections may still intentionally compare both tiers. */
export function preferPrimaryKnowledge<T>(items: T[], source: (item: T) => AiSource): T[] {
  const primary = items.filter((item) => ["uploaded", "managed"].includes(source(item).sourceType ?? "reference"));
  return primary.length ? primary : items;
}

export function orderKnowledgeSources(sources: AiSource[]): AiSource[] {
  const priority = { uploaded: 0, managed: 1, reference: 2 };
  return [...sources].sort((a, b) => priority[a.sourceType ?? "reference"] - priority[b.sourceType ?? "reference"]);
}
