import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithGame } from '@/test/harness';
import { CardLookupService } from '@/infrastructure/cards';
import { YDOC_CARDS_ON_BOARD } from '@/constants';
import type { WhiteboardCard } from '@/features/battlefield/types';
import { TokenCardSearchModal } from './TokenCardSearchModal';
import { useTokenCardSearchStore } from './tokenCardSearchStore';
import { createCustomTokenCard } from './customToken';

describe('custom tokens', () => {
  it('creates a named Banana on the shared board without a lookup', async () => {
    const lookup = new CardLookupService();
    const fetch = vi.spyOn(lookup, 'fetchCardByName');
    useTokenCardSearchStore.getState().open();
    const { yDoc, playerId } = renderWithGame(<TokenCardSearchModal cardLookup={lookup} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('checkbox', { name: /Custom token/ }));
    await user.type(screen.getByLabelText('Token name'), 'Banana');
    await user.click(screen.getByRole('button', { name: 'Create Token Card' }));
    const cards = [...yDoc.getMap<WhiteboardCard>(YDOC_CARDS_ON_BOARD).values()];
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ name: 'Banana', ownerId: playerId, type_line: 'Token' });
    expect(decodeURIComponent(cards[0].images!.front!.normal!)).toContain('Banana</text>');
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('escapes markup in the shared image and rejects blank names', () => {
    const card = createCustomTokenCard(' <script> & Banana ');
    expect(decodeURIComponent(card.images!.front!.normal!)).toContain('&lt;script&gt; &amp; Banana');
    expect(() => createCustomTokenCard('   ')).toThrow('Enter a token name');
  });
});
