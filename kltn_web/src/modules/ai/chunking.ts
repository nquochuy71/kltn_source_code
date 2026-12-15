export type TextChunk = {
  index: number;
  content: string;
  startOffset: number;
  endOffset: number;
};

export type ChunkTextOptions = {
  maxCharacters?: number;
  overlapCharacters?: number;
  minimumCharacters?: number;
};

function normalizeDocumentText(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function findNaturalBoundary(text: string, start: number, targetEnd: number): number {
  const minimumEnd = start + Math.floor((targetEnd - start) * 0.6);
  const section = text.slice(minimumEnd, targetEnd);
  const legalBoundary = [...section.matchAll(/\n(?=(?:Điều\s+\d+|Chương\s+[IVXLCDM\d]+|Mục\s+\d+|Phụ lục)\b)/giu)].at(-1)?.index;
  if (legalBoundary !== undefined) return minimumEnd + legalBoundary;
  const candidates = [section.lastIndexOf("\n\n"), section.lastIndexOf(". "), section.lastIndexOf("; ")];
  const boundary = Math.max(...candidates);
  return boundary >= 0 ? minimumEnd + boundary + (section.slice(boundary, boundary + 2) === ". " ? 1 : 0) : targetEnd;
}

export function chunkKnowledgeText(text: string, options: ChunkTextOptions = {}): TextChunk[] {
  const normalized = normalizeDocumentText(text);
  if (!normalized) return [];

  const maxCharacters = Math.max(300, options.maxCharacters ?? 1_200);
  const overlapCharacters = Math.min(
    Math.max(0, options.overlapCharacters ?? 150),
    Math.floor(maxCharacters / 3),
  );
  const minimumCharacters = Math.min(
    Math.max(50, options.minimumCharacters ?? 200),
    maxCharacters,
  );

  const chunks: TextChunk[] = [];
  let start = 0;
  while (start < normalized.length) {
    const targetEnd = Math.min(normalized.length, start + maxCharacters);
    let end = targetEnd === normalized.length
      ? targetEnd
      : findNaturalBoundary(normalized, start, targetEnd);
    if (end - start < minimumCharacters && targetEnd < normalized.length) end = targetEnd;

    const content = normalized.slice(start, end).trim();
    if (content) {
      chunks.push({ index: chunks.length, content, startOffset: start, endOffset: end });
    }
    if (end >= normalized.length) break;
    const nextStart = Math.max(start + 1, end - overlapCharacters);
    start = nextStart;
  }

  return chunks;
}
