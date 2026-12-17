/**
 * useAnyDialogOpen — true while any modal dialog is on screen.
 *
 * For overlays that must step aside when a dialog opens (the onboarding tour's
 * coach mark sits above everything and would otherwise cover a dialog's own
 * buttons). There is no single store that every dialog reports to —
 * `hotkeyStore.isModalOpen` is only set by the few dialogs that need to switch
 * hotkey scope — so this reads the DOM instead.
 *
 * Cheap by construction: every dialog in the app is a Radix dialog, which
 * portals into `document.body`, so only `body`'s *direct* children are observed.
 * The board's per-frame transform and attribute churn never triggers it.
 *
 * Popovers are deliberately not dialogs here. Radix gives popover content
 * `role="dialog"` too, but a popover (e.g. the card context menu) is part of
 * normal play, not an interruption of it.
 */
import { useCallback, useSyncExternalStore } from 'react';

const DIALOG_SELECTOR = '[role="dialog"], [role="alertdialog"]';
const POPOVER_WRAPPER = '[data-radix-popper-content-wrapper]';

export function isAnyDialogOpen(root: ParentNode = document): boolean {
  for (const el of root.querySelectorAll(DIALOG_SELECTOR)) {
    if (!el.closest(POPOVER_WRAPPER)) return true;
  }
  return false;
}

/** @param enabled Skip the observer entirely when the caller doesn't care (returns false). */
export function useAnyDialogOpen(enabled = true): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!enabled || typeof MutationObserver === 'undefined') return () => {};
      const observer = new MutationObserver(onChange);
      observer.observe(document.body, { childList: true });
      return () => observer.disconnect();
    },
    [enabled],
  );
  const getSnapshot = useCallback(() => enabled && isAnyDialogOpen(), [enabled]);
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
