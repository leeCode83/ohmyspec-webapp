import { describe, expect, it } from "vitest";
import type { DocumentType } from "./queries";
import { TEMPLATE_MARKDOWN } from "./templates";

const ALL_TYPES: DocumentType[] = [
  "spec",
  "urs",
  "plan",
  "tasks",
  "diagram",
  "blank",
];

describe("TEMPLATE_MARKDOWN", () => {
  it("covers exactly the six type CHECK values", () => {
    expect(Object.keys(TEMPLATE_MARKDOWN).sort()).toEqual([...ALL_TYPES].sort());
  });

  it.each(ALL_TYPES.filter((t) => t !== "blank"))(
    "template %s starts with an H1 and carries H2 sections",
    (type) => {
      const md = TEMPLATE_MARKDOWN[type];
      expect(md.startsWith("# ")).toBe(true);
      expect(md).toMatch(/^## /m);
    },
  );

  it("blank template is empty", () => {
    expect(TEMPLATE_MARKDOWN.blank).toBe("");
  });

  it("diagram template contains exactly one mermaid fence with a flowchart", () => {
    const md = TEMPLATE_MARKDOWN.diagram;
    const fences = md.match(/```mermaid\n/g) ?? [];
    expect(fences).toHaveLength(1);
    expect(md).toContain("flowchart");
  });

  it("tasks template uses a GFM task list", () => {
    expect(TEMPLATE_MARKDOWN.tasks).toMatch(/^- \[ \] /m);
  });

  it("every template fits within the 4 MB content cap", () => {
    for (const md of Object.values(TEMPLATE_MARKDOWN)) {
      expect(Buffer.byteLength(md, "utf8")).toBeLessThan(4 * 1024 * 1024);
    }
  });
});
