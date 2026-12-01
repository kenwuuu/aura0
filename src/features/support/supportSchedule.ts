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
 * ── Not a nag ──────────────────────────────────────────────────────────────
 * The prompt is a corner toast that never blocks play, and it shows at most once
 * per session. After it's shown it snoozes for {@link SNOOZE_DAYS_AFTER_SHOWN}
 * days, or {@link SNOOZE_DAYS_AFTER_SUPPORT} if they went to Ko-fi. "Don't ask
 * again" is permanent. The snooze is written when the prompt is *shown*, so a
 * reload or an ignored toast still counts.
 */

export const MIN_PRIOR_VISITS = 3;
export const MIN_ACTIVE_MINUTES = 20;
export const SNOOZE_DAYS_AFTER_SHOWN = 30;
export const SNOOZE_DAYS_AFTER_SUPPORT = 120;

const STORAGE_KEY = 'aura:support-prompt';
const DAY_MS = 24 * 60 * 60 * 1000;

export interface SupportPromptState {
  /** ISO time before which the prompt stays quiet. */
  snoozeUntil?: string;
  /** "Don't ask again". */
  optedOut?: boolean;
}

/** Null when storage is unusable — callers must treat that as "don't show". */
export function readSupportPromptState(): SupportPromptState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const { snoozeUntil, optedOut } = parsed as Record<string, unknown>;
    return {
      snoozeUntil: typeof snoozeUntil === 'string' ? snoozeUntil : undefined,
      optedOut: optedOut === true,
    };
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

function snoozeFor(days: number, now: Date): void {
  write({ ...readSupportPromptState(), snoozeUntil: new Date(now.getTime() + days * DAY_MS).toISOString() });
}

export const markSupportPromptShown = (now = new Date()) => snoozeFor(SNOOZE_DAYS_AFTER_SHOWN, now);
export const markSupportPromptSupported = (now = new Date()) => snoozeFor(SNOOZE_DAYS_AFTER_SUPPORT, now);
export const optOutOfSupportPrompt = () => write({ ...readSupportPromptState(), optedOut: true });

/** Is this player eligible at all this session? Active time is checked separately by the caller. */
export function isSupportPromptEligible(priorVisits: number, now = new Date()): boolean {
  if (priorVisits < MIN_PRIOR_VISITS) return false;
  const state = readSupportPromptState();
  if (!state || state.optedOut) return false;
  if (state.snoozeUntil && now.getTime() < Date.parse(state.snoozeUntil)) return false;
  return true;
}
