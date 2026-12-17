/**
 * When to ask a player, unprompted, to support Aura on Ko-fi.
 *
 * ── The moment ─────────────────────────────────────────────────────────────
 * Not on load. The foil store promo already owns "open something on load" for
 * long-time players, and an ask before someone has played has nothing to stand
 * on. Instead the prompt waits until the player has spent
 * {@link MIN_ACTIVE_MINUTES} with the tab visible in this session. By then
 * Aura has just given them a game, which is the moment a "thanks, here's a
 * coffee" feels fair rather than pushy.
 *
 * ── The audience ───────────────────────────────────────────────────────────
 * Returning players only ({@link MIN_PRIOR_VISITS}+ prior visits). This is also
 * the onboarding tour's upper bound, so a new player in the tour is never asked.
 *
 * ── How often ──────────────────────────────────────────────────────────────
 * A corner toast that never blocks play, at most once per session, and then not
 * again for {@link SNOOZE_DAYS} days, whatever the player chose. There is
 * deliberately no permanent opt-out: it comes back monthly. The snooze is written
 * when the prompt is *shown*, so a reload or an ignored toast still counts.
 */

export const MIN_PRIOR_VISITS = 3;
export const MIN_ACTIVE_MINUTES = 20;
export const SNOOZE_DAYS = 30;

/**
 * Versioned so a release can reset everyone's schedule: bumping the suffix makes
 * every browser's old snooze invisible, so the next session past the thresholds
 * asks again. v2: monthly cadence, opt-out removed.
 */
const STORAGE_KEY = 'aura:support-prompt:v2';
const DAY_MS = 24 * 60 * 60 * 1000;

export interface SupportPromptState {
  /** ISO time before which the prompt stays quiet. */
  snoozeUntil?: string;
}

/** Null when storage is unusable — callers must treat that as "don't show". */
export function readSupportPromptState(): SupportPromptState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const { snoozeUntil } = parsed as Record<string, unknown>;
    return { snoozeUntil: typeof snoozeUntil === 'string' ? snoozeUntil : undefined };
  } catch {
    // Storage blocked: we couldn't remember a dismissal, so never ask.
    return null;
  }
}

function write(state: SupportPromptState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Nothing to do: reads fail closed for this browser.
  }
}

/** Start the {@link SNOOZE_DAYS}-day quiet period. Called when the prompt is shown. */
export function markSupportPromptShown(now = new Date()): void {
  write({ snoozeUntil: new Date(now.getTime() + SNOOZE_DAYS * DAY_MS).toISOString() });
}

/** Is this player eligible at all this session? Active time is checked separately by the caller. */
export function isSupportPromptEligible(priorVisits: number, now = new Date()): boolean {
  if (priorVisits < MIN_PRIOR_VISITS) return false;
  const state = readSupportPromptState();
  if (!state) return false;
  if (state.snoozeUntil && now.getTime() < Date.parse(state.snoozeUntil)) return false;
  return true;
}
