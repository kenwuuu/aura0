/**
 * GitHub-flavoured markdown, loaded on first render.
 *
 * Only the Help, Patch Notes and Announcement modals render markdown, and the
 * parser is about a fifth of the app's JavaScript. Splitting it out means that
 * code downloads the first time a modal opens, not on every boot. Use these
 * components, never `react-markdown` directly.
 */
import { lazy, Suspense } from 'react';
import type { MarkdownRendererProps } from './MarkdownRenderer';

/**
 * The bare lazy renderer. It suspends while loading, so the caller must put a
 * `<Suspense>` above it. Use this when the code around it has to wait for the
 * rendered text, such as an effect that measures or scrolls to it: a boundary
 * placed above that code holds back its effects until the text is in the DOM.
 */
export const SuspendingMarkdown = lazy(() => import('./MarkdownRenderer'));

/** Markdown with its own boundary. It renders nothing until the parser loads. */
export function Markdown(props: MarkdownRendererProps) {
  return (
    <Suspense fallback={null}>
      <SuspendingMarkdown {...props} />
    </Suspense>
  );
}
