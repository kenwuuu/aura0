import { useEffect } from 'react';
import { toast } from 'sonner';
import posthog from 'posthog-js';
import { Coffee, X } from 'lucide-react';
import { visitsBeforeThisSession } from '@/shared/services/visitCount';
import { openKofi } from './kofi';
import {
  MIN_ACTIVE_MINUTES,
  isSupportPromptEligible,
  markSupportPromptShown,
  markSupportPromptSupported,
  optOutOfSupportPrompt,
} from './supportSchedule';

/** How often the visible-time clock ticks. Coarse on purpose: this only needs minutes. */
export const TICK_MS = 15_000;
/** How long the toast stays up if ignored. */
const TOAST_DURATION_MS = 60_000;
const TOAST_ID = 'support-prompt';

/** A dialog is up (deck import, settings, a pile viewer…): wait rather than talk over it. */
function isDialogOpen(): boolean {
  return document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;
}

type Choice = 'support' | 'not-now' | 'never';

function SupportCard({ onChoose }: { onChoose: (choice: Choice) => void }) {
  // The Toaster's global toastOptions already give every toast its dark card,
  // border and padding, so this only lays out the content inside it.
  return (
    <div role="region" aria-label="Support Aura" className="relative w-full text-white">
      <button
        type="button"
        onClick={() => onChoose('not-now')}
        aria-label="Close"
        className="absolute -right-1 -top-1 rounded p-1 text-gray-400 hover:text-white"
      >
        <X size={16} />
      </button>
      <p className="mb-1 pr-6 font-semibold">Enjoying Aura?</p>
      <p className="mb-3 text-sm text-gray-300">
        Aura is free and has no ads. Donations pay for the servers that run your games. If it's
        earned a coffee, it'd mean a lot.
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onChoose('support')}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#72a4f2] px-3 py-1.5 text-sm font-semibold text-[#0a0a0a] hover:bg-[#5a8ee2]"
        >
          <Coffee size={14} /> Buy me a coffee
        </button>
        <button
          type="button"
          onClick={() => onChoose('not-now')}
          className="whitespace-nowrap rounded-lg px-3 py-1.5 text-sm text-gray-300 hover:bg-white/10"
        >
          Not now
        </button>
      </div>
      <button
        type="button"
        onClick={() => onChoose('never')}
        className="mt-2 text-xs text-gray-500 underline-offset-2 hover:text-gray-300 hover:underline"
      >
        Don't ask again
      </button>
    </div>
  );
}

function showSupportToast(priorVisits: number): void {
  markSupportPromptShown();
  posthog.capture('support_prompt_shown', { prior_visits: priorVisits });

  const choose = (choice: Choice) => {
    toast.dismiss(TOAST_ID);
    posthog.capture('support_prompt_answered', { choice, prior_visits: priorVisits });
    if (choice === 'support') {
      markSupportPromptSupported();
      openKofi('support-prompt');
    } else if (choice === 'never') {
      optOutOfSupportPrompt();
    }
  };

  toast.custom(() => <SupportCard onChoose={choose} />, {
    id: TOAST_ID,
    duration: TOAST_DURATION_MS,
  });
}

/**
 * Asks a returning player, once, mid-session, to support Aura on Ko-fi.
 * Renders nothing itself. See `supportSchedule.ts` for when, and why then.
 */
export function SupportPrompt() {
  useEffect(() => {
    const priorVisits = visitsBeforeThisSession();
    if (!isSupportPromptEligible(priorVisits)) return;

    const needMs = MIN_ACTIVE_MINUTES * 60_000;
    let activeMs = 0;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') activeMs += TICK_MS;
      if (activeMs < needMs || isDialogOpen()) return;
      clearInterval(timer);
      // Re-check: another tab may have shown it or opted out meanwhile.
      if (isSupportPromptEligible(priorVisits)) showSupportToast(priorVisits);
    }, TICK_MS);
    return () => clearInterval(timer);
  }, []);

  return null;
}
