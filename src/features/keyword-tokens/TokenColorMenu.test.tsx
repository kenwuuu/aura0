import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { renderWithGame } from '@/test/harness';
import { makeToken } from '@/test/factories';
import { GameContextMenu } from '@/features/hotkeys/GameContextMenu';
import { useContextMenuStore } from '@/features/hotkeys/contextMenuStore';
import { YDOC_KEYWORD_TOKENS } from '@/constants';
import type { KeywordToken } from './types';
import { setTokenColor } from './tokenColors';

function setup(owner?: string) {
  const game = renderWithGame(<GameContextMenu />);
  const tokens = game.yDoc.getMap<KeywordToken>(YDOC_KEYWORD_TOKENS);
  tokens.set('counter', makeToken({ id: 'counter', title: '+1/+1', ownerId: owner ?? game.playerId, count: 5 }));
  act(() => useContextMenuStore.getState().openMenu({ target: { kind: 'token', id: 'counter' }, x: 10, y: 10 }));
  return { ...game, tokens };
}

describe('counter colors', () => {
  it('lets the owner recolor a +1/+1 counter and shares the result with a peer', async () => {
    const { yDoc, tokens } = setup();
    const before = tokens.get('counter')!;
    const user = userEvent.setup();
    await user.click(await screen.findByRole('menuitem', { name: 'Counter color' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Blue' }));
    expect(tokens.get('counter')).toEqual({ ...before, backgroundColor: '#93c5fd' });
    const peer = new Y.Doc();
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(yDoc));
    expect(peer.getMap<KeywordToken>(YDOC_KEYWORD_TOKENS).get('counter')?.backgroundColor).toBe('#93c5fd');
    peer.destroy();
  });
  it('hides color choices for opponent counters and rejects unauthorized or stale actions', () => {
    const { tokens } = setup('opponent');
    const before = tokens.get('counter');
    expect(screen.queryByRole('menuitem', { name: 'Counter color' })).not.toBeInTheDocument();
    setTokenColor('counter', '#93c5fd');
    setTokenColor('missing', '#93c5fd');
    expect(tokens.get('counter')).toEqual(before);
    expect(tokens.has('missing')).toBe(false);
  });
  it('ignores invalid colors', () => {
    const { tokens } = setup();
    const before = tokens.get('counter');
    setTokenColor('counter', 'invalid');
    expect(tokens.get('counter')).toEqual(before);
  });
});
