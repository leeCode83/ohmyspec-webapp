import { Markdown } from "@tiptap/markdown";
import { TaskItem } from "@tiptap/extension-task-item";
import { TaskList } from "@tiptap/extension-task-list";
import { Table } from "@tiptap/extension-table";
import { TableCell } from "@tiptap/extension-table";
import { TableHeader } from "@tiptap/extension-table";
import { TableRow } from "@tiptap/extension-table";
import { StarterKit } from "@tiptap/starter-kit";
import { MermaidBlock } from "./mermaid-node";

/**
 * The editor's extension set (spec locked decision 15). One source of truth
 * so the headless round-trip test exercises exactly what DocumentEditor
 * mounts. MermaidBlock replaces StarterKit's plain code block; the official
 * Markdown extension provides the markdown ⇄ doc serialization.
 */
export function documentExtensions() {
  return [
    StarterKit.configure({ codeBlock: false }),
    Markdown,
    MermaidBlock,
    TaskList,
    TaskItem.configure({ nested: true }),
    Table,
    TableRow,
    TableCell,
    TableHeader,
  ];
}
