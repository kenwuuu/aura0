/**
 * The eager half of `<Markdown>`: react-markdown + remark-gfm.
 *
 * Only `Markdown.tsx` may import this file, and only with `import()`.
 * Anything that imports it statically pulls the markdown stack (micromark,
 * unified, mdast, roughly 100 KB gzipped) back into the initial bundle.
 */
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

const REMARK_PLUGINS = [remarkGfm];

export interface MarkdownRendererProps {
  children: string;
  components?: Components;
}

export default function MarkdownRenderer({ children, components }: MarkdownRendererProps) {
  return (
    <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={components}>
      {children}
    </ReactMarkdown>
  );
}
