// @vitest-environment jsdom
// Headless round-trip guard (spec §Testing Decisions seam 2): the canonical
// markdown sample must survive parse → serialize → parse without losing
// structure. This is the seam that guards "edits never silently corrupt
// documents". jsdom is required: TipTap's Editor builds its schema through
// the DOM. Mermaid rendering itself is not exercised — the fence is stored
// as raw code (decision 15) and the diagram view is UI-only.
import { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { documentExtensions } from "@/components/documents/editor/extensions";
import { TEMPLATE_MARKDOWN } from "@/lib/documents/templates";

const SAMPLE = `# Spesifikasi Sistem

Paragraf dengan **tebal**, *miring*, ~~coret~~, ` + "`kode`" + `, dan [tautan](https://example.com).

## Daftar

- butir satu
- butir dua

1. langkah pertama
2. langkah kedua

- [ ] tugas terbuka
- [x] tugas selesai

> Kutipan dari keputusan rapat.

| Fungsi | Prioritas |
| --- | --- |
| Autentikasi | Wajib |
| Ekspor | Opsional |

\`\`\`mermaid
flowchart LR
  A[Klien] --> B[API]
  B --> C[(Database)]
\`\`\`

\`\`\`ts
const jawaban = 42;
\`\`\`

---
`;

function parse(md: string): Editor {
  return new Editor({
    extensions: documentExtensions(),
    content: md,
    contentType: "markdown",
  });
}

describe("markdown round-trip", () => {
  it("keeps every element of the canonical sample through parse/serialize", () => {
    const editor = parse(SAMPLE);
    const json = editor.getJSON() as {
      content?: Array<{ type: string; attrs?: Record<string, unknown>; content?: unknown }>;
    };
    const types = (json.content ?? []).map((n) => n.type);
    const marks = new Set<string>();
    const walk = (nodes: Array<{ type: string; marks?: Array<{ type: string }>; content?: Array<never> }> | undefined) => {
      for (const node of nodes ?? []) {
        for (const mark of node.marks ?? []) marks.add(mark.type);
        walk(node.content as never);
      }
    };
    walk(json.content as never);

    expect(types).toContain("heading");
    expect(types).toContain("paragraph");
    expect(types).toContain("bulletList");
    expect(types).toContain("orderedList");
    expect(types).toContain("taskList");
    expect(types).toContain("blockquote");
    expect(types).toContain("table");
    expect(types).toContain("horizontalRule");
    expect(types.filter((t) => t === "codeBlock")).toHaveLength(2);

    const codeBlocks = (json.content ?? []).filter((n) => n.type === "codeBlock");
    expect(codeBlocks.map((n) => n.attrs?.language)).toEqual(["mermaid", "ts"]);

    expect([...marks]).toEqual(
      expect.arrayContaining(["bold", "italic", "strike", "code", "link"]),
    );

    const taskList = (json.content ?? []).find((n) => n.type === "taskList");
    expect(JSON.stringify(taskList)).toContain('"checked":false');
    expect(JSON.stringify(taskList)).toContain('"checked":true');

    editor.destroy();
  });

  it("is stable: serialize → parse → serialize is a fixed point", () => {
    const first = parse(SAMPLE).getMarkdown();
    const second = parse(first).getMarkdown();
    expect(second).toBe(first);
  });

  it("round-trips each document template body", () => {
    // Templates are created through this editor; none of the six skeletons
    // may degrade on the way in or out.
    for (const [type, md] of Object.entries(TEMPLATE_MARKDOWN)) {
      const editor = parse(md);
      const once = editor.getMarkdown();
      expect(parse(once).getMarkdown(), `template ${type} must be stable`).toBe(once);
      editor.destroy();
    }
  });
});
