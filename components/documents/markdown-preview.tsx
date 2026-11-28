import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Read-only markdown body renderer for /d/[id] (spec §4). Server component:
 * the content is rendered once, no hydration. GFM tables/checkboxes are on
 * via remark-gfm. rehype-raw is deliberately NOT enabled — imported
 * documents come from untrusted extraction output, so raw HTML must never
 * reach the DOM. Typography rides on the wrapper's arbitrary-child
 * selectors (no typography plugin).
 */
export function MarkdownPreview({ content }: { content: string }) {
  return (
    <div
      className={`text-sm leading-relaxed [&>*+*]:mt-4
        [&_h1]:font-heading [&_h1]:text-xl [&_h1]:font-bold
        [&_h2]:font-heading [&_h2]:text-lg [&_h2]:font-bold
        [&_h3]:font-heading [&_h3]:text-base [&_h3]:font-bold
        [&_p]:text-sm [&_p]:leading-relaxed
        [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:mt-1
        [&_table]:w-full [&_table]:border-collapse [&_table]:border [&_table]:border-border
        [&_th]:border [&_th]:border-border [&_th]:bg-secondary [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_th]:font-medium
        [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1 [&_td]:align-top
        [&_code]:rounded [&_code]:bg-secondary [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-xs
        [&_pre]:overflow-x-auto
        [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground
        [&_hr]:border-border
        [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4`}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
    </div>
  );
}
