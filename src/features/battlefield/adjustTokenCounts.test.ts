import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { YDOC_KEYWORD_TOKENS } from '@/constants';
import { useHotkeyStore } from '@/app/stores/hotkeyStore';
import { makeToken } from '@/test/factories';
import type { KeywordToken } from '@/features/keyword-tokens/types';
import { adjustTokenCounts } from './adjustTokenCounts';

function setup() {
  const doc = new Y.Doc();
  const tokens = doc.getMap<KeywordToken>(YDOC_KEYWORD_TOKENS);
  for (const [id, ownerId, count] of [['a', 'p1', 1], ['b', 'p1', 4], ['opponent', 'p2', 7], ['outside', 'p1', 9]] as const) {
    tokens.set(id, makeToken({ id, ownerId, count }));
  }
  useHotkeyStore.getState().setSelectedTokenIds(new Set(['a', 'b', 'opponent', 'deleted']));
  return { doc, tokens };
}

describe('selected counters', () => {
  it.each([1, -1])('applies delta %s to owned selected counters in one transaction', (delta) => {
    const { tokens } = setup();
    const observe = vi.fn();
    tokens.observe(observe);
    adjustTokenCounts(tokens, 'a', 'p1', delta);
    expect(tokens.get('a')?.count).toBe(1 + delta);
    expect(tokens.get('b')?.count).toBe(4 + delta);
    expect(tokens.get('opponent')?.count).toBe(7);
    expect(tokens.get('outside')?.count).toBe(9);
    expect(observe).toHaveBeenCalledTimes(1);
  });
  it('acts only on an unselected target and refuses opponent targets', () => {
    const { tokens } = setup();
    adjustTokenCounts(tokens, 'outside', 'p1', 1);
    adjustTokenCounts(tokens, 'opponent', 'p1', 1);
    expect(tokens.get('outside')?.count).toBe(10);
    expect(tokens.get('a')?.count).toBe(1);
    expect(tokens.get('b')?.count).toBe(4);
    expect(tokens.get('opponent')?.count).toBe(7);
  });
});
