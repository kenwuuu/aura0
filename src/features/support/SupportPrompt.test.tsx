import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import posthog from 'posthog-js';
import { Toaster } from '@/shared/ui/sonner';
import { recordVisit } from '@/shared/services/visitCount';
import { SupportPrompt, TICK_MS } from './SupportPrompt';
import { MIN_ACTIVE_MINUTES, MIN_PRIOR_VISITS, readSupportPromptState } from './supportSchedule';

vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));

function arriveWith(priorVisits: number): void {
  localStorage.setItem('aura-visit-count', String(priorVisits));
  recordVisit();
}

function renderApp() {
  return render(
    <>
      <Toaster />
      <SupportPrompt />
    </>,
  );
}

/** Play for the threshold, one tick at a time, as the real interval would. */
async function playFor(minutes: number) {
  const ticks = Math.ceil((minutes * 60_000) / TICK_MS);
  for (let i = 0; i < ticks; i++) {
    await act(async () => {
      vi.advanceTimersByTime(TICK_MS);
    });
  }
}

describe('SupportPrompt', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(posthog.capture).mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('asks a returning player after a long stretch of play', async () => {
    arriveWith(MIN_PRIOR_VISITS);
    renderApp();

    await playFor(MIN_ACTIVE_MINUTES - 1);
    expect(screen.queryByRole('region', { name: 'Support Aura' })).not.toBeInTheDocument();

    await playFor(1);
    expect(await screen.findByRole('region', { name: 'Support Aura' })).toBeInTheDocument();
    expect(posthog.capture).toHaveBeenCalledWith('support_prompt_shown', { prior_visits: MIN_PRIOR_VISITS });
  });

  it('never asks a new player', async () => {
    arriveWith(0);
    renderApp();

    await playFor(MIN_ACTIVE_MINUTES + 5);

    expect(screen.queryByRole('region', { name: 'Support Aura' })).not.toBeInTheDocument();
  });

  it('waits while a dialog is open instead of talking over it', async () => {
    arriveWith(MIN_PRIOR_VISITS);
    renderApp();
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.appendChild(dialog);

    await playFor(MIN_ACTIVE_MINUTES + 1);
    expect(screen.queryByRole('region', { name: 'Support Aura' })).not.toBeInTheDocument();

    dialog.remove();
    await playFor(0.25);
    expect(await screen.findByRole('region', { name: 'Support Aura' })).toBeInTheDocument();
  });

  it('opens Ko-fi and backs off when the player chooses to support', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    arriveWith(MIN_PRIOR_VISITS);
    renderApp();
    await playFor(MIN_ACTIVE_MINUTES);

    await user.click(await screen.findByRole('button', { name: /buy me a coffee/i }));

    expect(openSpy).toHaveBeenCalledWith('https://ko-fi.com/aura0', '_blank', 'noopener,noreferrer');
    expect(posthog.capture).toHaveBeenCalledWith('kofi_opened', { source: 'support-prompt' });
    expect(posthog.capture).toHaveBeenCalledWith('support_prompt_answered', { choice: 'support', prior_visits: MIN_PRIOR_VISITS });
  });

  it('names how many times they have played, and offers no permanent opt-out', async () => {
    arriveWith(13);
    renderApp();
    await playFor(MIN_ACTIVE_MINUTES);

    const card = await screen.findByRole('region', { name: 'Support Aura' });
    expect(card).toHaveTextContent("You've played on Aura 14 times");
    expect(screen.queryByRole('button', { name: /don't ask again/i })).not.toBeInTheDocument();
  });

  it('snoozes for 30 days once shown, whatever the answer', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    arriveWith(MIN_PRIOR_VISITS);
    renderApp();
    await playFor(MIN_ACTIVE_MINUTES);

    await user.click(await screen.findByRole('button', { name: 'Not now' }));

    const until = Date.parse(readSupportPromptState()?.snoozeUntil ?? '');
    const days = (until - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
  });
});
