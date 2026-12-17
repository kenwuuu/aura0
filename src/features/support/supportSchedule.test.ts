import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  MIN_PRIOR_VISITS,
  SNOOZE_DAYS,
  isSupportPromptEligible,
  markSupportPromptShown,
} from './supportSchedule';

const DAY = 24 * 60 * 60 * 1000;
const now = new Date('2026-12-01T12:00:00Z');
const later = (days: number) => new Date(now.getTime() + days * DAY);

describe('isSupportPromptEligible', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('asks a returning player who has never seen it', () => {
    expect(isSupportPromptEligible(MIN_PRIOR_VISITS, now)).toBe(true);
  });

  it('never asks a player still in the onboarding audience', () => {
    expect(isSupportPromptEligible(MIN_PRIOR_VISITS - 1, now)).toBe(false);
  });

  it('comes back every 30 days', () => {
    markSupportPromptShown(now);

    expect(SNOOZE_DAYS).toBe(30);
    expect(isSupportPromptEligible(10, later(SNOOZE_DAYS - 1))).toBe(false);
    expect(isSupportPromptEligible(10, later(SNOOZE_DAYS))).toBe(true);

    // ...and again a month after that.
    markSupportPromptShown(later(SNOOZE_DAYS));
    expect(isSupportPromptEligible(10, later(2 * SNOOZE_DAYS - 1))).toBe(false);
    expect(isSupportPromptEligible(10, later(2 * SNOOZE_DAYS))).toBe(true);
  });

  it('ignores the old schedule, including a permanent opt-out from before', () => {
    // v1 stored long snoozes and "Don't ask again". This release resets everyone.
    localStorage.setItem(
      'aura:support-prompt',
      JSON.stringify({ snoozeUntil: later(365).toISOString(), optedOut: true }),
    );

    expect(isSupportPromptEligible(10, now)).toBe(true);
  });

  it('fails closed on unparseable state but ignores a non-object value', () => {
    localStorage.setItem('aura:support-prompt:v2', '{not json');
    expect(isSupportPromptEligible(10, now)).toBe(false);

    localStorage.setItem('aura:support-prompt:v2', '"a string"');
    expect(isSupportPromptEligible(10, now)).toBe(true);
  });

  it('fails closed when storage is blocked, since it could not remember having asked', () => {
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    expect(isSupportPromptEligible(10, now)).toBe(false);
  });
});
