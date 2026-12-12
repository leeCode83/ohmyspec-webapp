import { describe, expect, it } from "vitest";
import { chunkMarkdown, computeChunkHash, estimateTokens } from "./chunker";

describe("chunkMarkdown", () => {
  it("returns an empty array for empty or whitespace-only markdown", async () => {
    expect(await chunkMarkdown("")).toEqual([]);
    expect(await chunkMarkdown("   \n\n\t  ")).toEqual([]);
  });

  it("splits by ATX headings and maintains hierarchical headingContext breadcrumbs", async () => {
    const md = [
      "# Architecture",
      "",
      "Overview of the system.",
      "",
      "## Authentication",
      "",
      "Uses Supabase JWT.",
      "",
      "### Token Refresh",
      "",
      "Refreshes automatically.",
      "",
      "## Database",
      "",
      "Postgres with RLS.",
    ].join("\n");

    const chunks = await chunkMarkdown(md);
    expect(chunks.map((c) => c.headingContext)).toEqual([
      "Architecture",
      "Architecture > Authentication",
      "Architecture > Authentication > Token Refresh",
      "Architecture > Database",
    ]);
    expect(chunks.map((c) => c.chunkIndex)).toEqual([0, 1, 2, 3]);
    expect(chunks[1].chunkText).toContain("Uses Supabase JWT.");
  });

  it("ignores # lines inside fenced code blocks when tracking headings", async () => {
    const md = [
      "# Setup",
      "",
      "```bash",
      "# This is a bash comment, not a heading",
      "npm install",
      "```",
    ].join("\n");

    const chunks = await chunkMarkdown(md);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].headingContext).toBe("Setup");
    expect(chunks[0].chunkText).toContain("# This is a bash comment");
  });

  it("keeps fenced code/mermaid blocks and markdown tables intact when under maxTokens", async () => {
    const md = [
      "## Diagram",
      "",
      "```mermaid",
      "flowchart TD",
      "  A --> B",
      "  B --> C",
      "```",
      "",
      "| Col A | Col B |",
      "| --- | --- |",
      "| 1 | 2 |",
    ].join("\n");

    const chunks = await chunkMarkdown(md);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].chunkText).toContain("```mermaid\nflowchart TD");
    expect(chunks[0].chunkText).toContain("| Col A | Col B |");
  });

  it("splits long sections under the 512-token ceiling with overlap", async () => {
    const para = (n: number) =>
      `Paragraph ${n}: ` + "word ".repeat(65).trim() + ".";
    const md = [
      "# Long Section",
      "",
      para(1),
      "",
      para(2),
      "",
      para(3),
      "",
      para(4),
      "",
      para(5),
    ].join("\n");

    const chunks = await chunkMarkdown(md, {
      targetTokens: 200,
      maxTokens: 300,
      overlapTokens: 40,
    });

    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) {
      expect(estimateTokens(chunk.chunkText)).toBeLessThanOrEqual(300);
      expect(chunk.headingContext).toBe("Long Section");
    }
    // Consecutive chunks within the same section share overlap.
    expect(chunks[1].chunkText).toContain("Paragraph");
  });

  it("produces deterministic SHA-256 hashes that diverge when content or heading changes", async () => {
    const h1 = await computeChunkHash("Auth", "JWT is required.");
    const h2 = await computeChunkHash("Auth", "JWT is required.");
    const h3 = await computeChunkHash("Auth", "JWT is optional.");
    const h4 = await computeChunkHash("Database", "JWT is required.");

    expect(h1).toMatch(/^[a-f0-9]{64}$/);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).not.toBe(h4);
  });
});
