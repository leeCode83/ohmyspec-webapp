/**
 * Heading-aware markdown chunker and deterministic SHA-256 hasher for
 * local browser RAG (`bge-small-en-v1.5-q8`, 512-token hard ceiling).
 */

/** A single chunk ready for embedding and `document_chunks` upsert. */
export interface DocumentChunkInput {
  chunkIndex: number;
  headingContext: string;
  chunkText: string;
  contentHash: string;
}

/** Optional sizing parameters for {@link chunkMarkdown}. */
export interface ChunkOptions {
  targetTokens?: number;
  maxTokens?: number;
  overlapTokens?: number;
}

interface MarkdownSection {
  headingContext: string;
  body: string;
}

const DEFAULT_TARGET_TOKENS = 400;
const DEFAULT_MAX_TOKENS = 512;
const DEFAULT_OVERLAP_TOKENS = 50;

const HEADING_RE = /^(#{1,4})\s+(.+?)\s*$/;
const FENCE_RE = /^(\s*)(`{3,}|~{3,})/;

/**
 * Estimates token count conservatively (~3.5 chars/token) so chunks stay
 * safely below `bge-small-en-v1.5`'s 512-token hard limit.
 *
 * @param text Input markdown or prose.
 * @returns Estimated token count.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 3.5);
}

/**
 * Computes a deterministic lowercase SHA-256 hex digest over
 * `${headingContext}\n${chunkText}` for incremental RAG sync.
 *
 * @param headingContext Heading breadcrumb (e.g. `"Auth > JWT"`).
 * @param chunkText Chunk markdown text.
 * @returns 64-character hex SHA-256 digest.
 */
export async function computeChunkHash(
  headingContext: string,
  chunkText: string,
): Promise<string> {
  const bytes = new TextEncoder().encode(`${headingContext}\n${chunkText}`);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Splits markdown into sections by ATX headings (`#`–`####`), ignoring
 * `#` lines inside fenced code blocks.
 */
function splitIntoSections(markdown: string): MarkdownSection[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const sections: MarkdownSection[] = [];
  const headingStack: Array<{ level: number; text: string }> = [];
  let currentLines: string[] = [];
  let activeFence: string | null = null;

  const currentContext = () => headingStack.map((h) => h.text).join(" > ");

  const flushSection = () => {
    const body = currentLines.join("\n").trim();
    if (body.length > 0) {
      sections.push({ headingContext: currentContext(), body });
    }
    currentLines = [];
  };

  for (const line of lines) {
    const fenceMatch = line.match(FENCE_RE);
    if (fenceMatch) {
      const marker = fenceMatch[2][0];
      if (!activeFence) {
        activeFence = marker;
      } else if (activeFence === marker) {
        activeFence = null;
      }
      currentLines.push(line);
      continue;
    }

    if (!activeFence) {
      const headingMatch = line.match(HEADING_RE);
      if (headingMatch) {
        flushSection();
        const level = headingMatch[1].length;
        const text = headingMatch[2].replace(/\s+#+\s*$/, "").trim();
        while (
          headingStack.length > 0 &&
          headingStack[headingStack.length - 1].level >= level
        ) {
          headingStack.pop();
        }
        headingStack.push({ level, text });
        continue;
      }
    }

    currentLines.push(line);
  }

  flushSection();
  return sections;
}

/**
 * Groups a section body into atomic blocks (fenced code blocks, markdown
 * tables, or blank-line-separated paragraphs) so structured blocks stay intact.
 */
function splitIntoAtomicBlocks(body: string): string[] {
  const lines = body.split("\n");
  const blocks: string[] = [];
  let buffer: string[] = [];
  let activeFence: string | null = null;

  const flush = () => {
    const text = buffer.join("\n").trim();
    if (text.length > 0) blocks.push(text);
    buffer = [];
  };

  for (const line of lines) {
    const fenceMatch = line.match(FENCE_RE);
    if (fenceMatch) {
      const marker = fenceMatch[2][0];
      if (!activeFence) {
        if (buffer.length > 0 && buffer[buffer.length - 1].trim() === "") {
          flush();
        }
        activeFence = marker;
      } else if (activeFence === marker) {
        activeFence = null;
      }
      buffer.push(line);
      continue;
    }

    if (!activeFence && line.trim() === "") {
      flush();
      continue;
    }

    buffer.push(line);
  }

  flush();
  return blocks;
}

/** Splits an oversized single block by lines/chars so it never exceeds `maxTokens`. */
function splitOversizedBlock(block: string, maxTokens: number): string[] {
  if (estimateTokens(block) <= maxTokens) return [block];

  const lines = block.split("\n");
  const parts: string[] = [];
  let current: string[] = [];

  for (const line of lines) {
    const candidate = current.length > 0 ? `${current.join("\n")}\n${line}` : line;
    if (estimateTokens(candidate) <= maxTokens) {
      current.push(line);
    } else {
      if (current.length > 0) {
        parts.push(current.join("\n"));
        current = [];
      }
      if (estimateTokens(line) <= maxTokens) {
        current.push(line);
      } else {
        const maxChars = Math.max(32, Math.floor(maxTokens * 3.5));
        for (let i = 0; i < line.length; i += maxChars) {
          parts.push(line.slice(i, i + maxChars));
        }
      }
    }
  }

  if (current.length > 0) {
    parts.push(current.join("\n"));
  }
  return parts;
}

/** Packs atomic blocks into chunks targeting `targetTokens` with `overlapTokens`. */
function packSectionBlocks(
  blocks: string[],
  targetTokens: number,
  maxTokens: number,
  overlapTokens: number,
): string[] {
  const atomic = blocks.flatMap((b) => splitOversizedBlock(b, maxTokens));
  const chunks: string[] = [];
  let current: string[] = [];

  const joinBlocks = (items: string[]) => items.join("\n\n");

  for (const block of atomic) {
    const candidate = joinBlocks([...current, block]);
    if (current.length === 0 || estimateTokens(candidate) <= targetTokens) {
      current.push(block);
      continue;
    }

    if (estimateTokens(candidate) <= maxTokens && current.length === 0) {
      current.push(block);
      continue;
    }

    chunks.push(joinBlocks(current));

    // Carry trailing blocks up to overlapTokens into the next chunk.
    const overlap: string[] = [];
    let overlapCount = 0;
    for (let i = current.length - 1; i >= 0; i--) {
      const tokens = estimateTokens(current[i]);
      if (overlapCount + tokens > overlapTokens) break;
      overlap.unshift(current[i]);
      overlapCount += tokens;
    }

    const withOverlap = joinBlocks([...overlap, block]);
    current = estimateTokens(withOverlap) <= maxTokens ? [...overlap, block] : [block];
  }

  if (current.length > 0) {
    chunks.push(joinBlocks(current));
  }

  return chunks;
}

/**
 * Chunks markdown into heading-aware segments with deterministic SHA-256
 * hashes for incremental RAG indexing.
 *
 * @param markdown Raw markdown document content.
 * @param opts Optional token target, ceiling, and overlap settings.
 * @returns Ordered array of {@link DocumentChunkInput}.
 */
export async function chunkMarkdown(
  markdown: string,
  opts?: ChunkOptions,
): Promise<DocumentChunkInput[]> {
  if (!markdown || markdown.trim().length === 0) {
    return [];
  }

  const targetTokens = opts?.targetTokens ?? DEFAULT_TARGET_TOKENS;
  const maxTokens = opts?.maxTokens ?? DEFAULT_MAX_TOKENS;
  const overlapTokens = opts?.overlapTokens ?? DEFAULT_OVERLAP_TOKENS;

  const sections = splitIntoSections(markdown);
  const results: DocumentChunkInput[] = [];
  let chunkIndex = 0;

  for (const section of sections) {
    const blocks = splitIntoAtomicBlocks(section.body);
    const packed = packSectionBlocks(blocks, targetTokens, maxTokens, overlapTokens);
    for (const chunkText of packed) {
      const contentHash = await computeChunkHash(section.headingContext, chunkText);
      results.push({
        chunkIndex: chunkIndex++,
        headingContext: section.headingContext,
        chunkText,
        contentHash,
      });
    }
  }

  return results;
}
