import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  MIN_PRIOR_VISITS,
  SNOOZE_DAYS_AFTER_SHOWN,
  SNOOZE_DAYS_AFTER_SUPPORT,
  isSupportPromptEligible,
  markSupportPromptShown,
  markSupportPromptSupported,
  optOutOfSupportPrompt,
  readSupportPromptState,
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

  it('stays quiet for the snooze after being shown, then asks again', () => {
    markSupportPromptShown(now);

    expect(isSupportPromptEligible(10, later(SNOOZE_DAYS_AFTER_SHOWN - 1))).toBe(false);
    expect(isSupportPromptEligible(10, later(SNOOZE_DAYS_AFTER_SHOWN + 1))).toBe(true);
  });

  it('backs off longer for someone who already went to Ko-fi', () => {
    markSupportPromptShown(now);
    markSupportPromptSupported(now);

    expect(isSupportPromptEligible(10, later(SNOOZE_DAYS_AFTER_SHOWN + 1))).toBe(false);
    expect(isSupportPromptEligible(10, later(SNOOZE_DAYS_AFTER_SUPPORT + 1))).toBe(true);
  });

  it('never asks again after "Don\'t ask again"', () => {
    markSupportPromptShown(now);
    optOutOfSupportPrompt();

    expect(isSupportPromptEligible(10, later(1000))).toBe(false);
    expect(readSupportPromptState()?.snoozeUntil).toBeDefined();
  });

  it('fails closed on unparseable state but ignores a non-object value', () => {
    localStorage.setItem('aura:support-prompt', '{not json');
    expect(isSupportPromptEligible(10, now)).toBe(false);

    localStorage.setItem('aura:support-prompt', '"a string"');
    expect(isSupportPromptEligible(10, now)).toBe(true);
  });

  it('fails closed when storage is blocked, since it could not remember a dismissal', () => {
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    expect(isSupportPromptEligible(10, now)).toBe(false);
  });
});
