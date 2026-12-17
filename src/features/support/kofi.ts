/**
 * Opening the Ko-fi page, with the analytics that go with it.
 *
 * A "complete semantic action": every way into Ko-fi (toolbar link, overflow
 * menu, ⌘K, the in-session prompt) goes through here, so each one is counted
 * and tagged with where it came from. Ko-fi can't tell us which surface sent
 * someone, so this event is the only way to see which asks actually work.
 */
import posthog from 'posthog-js';

export const KOFI_URL = 'https://ko-fi.com/aura0';

export type KofiSource = 'toolbar' | 'overflow-menu' | 'command-palette' | 'support-prompt';

/** Record a Ko-fi visit without opening anything — for a real `<a href>` that opens itself. */
export function trackKofiOpened(source: KofiSource): void {
  posthog.capture('kofi_opened', { source });
}

/** Record the visit and open Ko-fi in a new tab. */
export function openKofi(source: KofiSource): void {
  trackKofiOpened(source);
  window.open(KOFI_URL, '_blank', 'noopener,noreferrer');
}
