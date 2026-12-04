import { describe, it, expect, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithGame } from '@/test/harness';
import { makeCard } from '@/test/factories';
import { YDOC_CARDS_ON_BOARD } from '@/constants';
import type { ScryfallCard } from '@/infrastructure/cards';
import type { WhiteboardCard } from '../types';
import { ChangePrintingDialog } from './ChangePrintingDialog';
import { useChangePrintingStore } from './changePrintingStore';

const printing = (id: string, set_name: string, collector_number: string, extra: Partial<ScryfallCard> = {}): ScryfallCard => ({
  id,
  name: 'Sol Ring',
  set_name,
  collector_number,
  released_at: '2026-10-02',
  image_uris: { normal: `https://img.test/${id}.jpg` },
  ...extra,
});

const PRINTINGS = [
  printing('frc-21', 'Reality Fracture Commander', '21'),
  printing('c21-263', 'Commander 2021', '263'),
  printing('tlh-1', 'Star Trek', '437', { lang: 'tlh' }),
];

function setup(fetchPrintings = vi.fn().mockResolvedValue(PRINTINGS)) {
  const game = renderWithGame(<ChangePrintingDialog cardLookup={{ fetchPrintings }} />);
  const yCards = game.yDoc.getMap<WhiteboardCard>(YDOC_CARDS_ON_BOARD);
  yCards.set('card-1', {
    ...makeCard({ id: 'card-1', name: 'Sol Ring', scryfallId: 'c21-263' }),
    zIndex: 1,
    ownerId: game.playerId,
  });
  act(() => useChangePrintingStore.getState().open('card-1'));
  return { ...game, yCards, fetchPrintings };
}

describe('ChangePrintingDialog', () => {
  it("lists the card's printings and marks the current one", async () => {
    const { fetchPrintings } = setup();

    expect(await screen.findByRole('button', { name: /Reality Fracture Commander · #21/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Commander 2021 · #263/ })).toHaveAttribute('aria-current', 'true');
    expect(fetchPrintings).toHaveBeenCalledWith('Sol Ring');
  });

  it('labels a printing that exists only in another language', async () => {
    setup();
    expect(await screen.findByRole('button', { name: /Star Trek · #437 · 2026 · TLH/ })).toBeInTheDocument();
  });

  it('applies the chosen printing to the board card and closes', async () => {
    const user = userEvent.setup();
    const { yCards } = setup();

    await user.click(await screen.findByRole('button', { name: /Reality Fracture Commander/ }));

    expect(yCards.get('card-1')!.scryfallId).toBe('frc-21');
    expect(yCards.get('card-1')!.images?.front?.normal).toBe('https://img.test/frc-21.jpg');
    expect(useChangePrintingStore.getState().cardId).toBeNull();
  });

  it('says so when Scryfall cannot be reached', async () => {
    setup(vi.fn().mockRejectedValue(new Error('offline')));
    expect(await screen.findByText(/Could not load printings/)).toBeInTheDocument();
  });

  it('closes if the card leaves the board while the picker is open', async () => {
    const { yCards } = setup();
    await screen.findByRole('button', { name: /Reality Fracture Commander/ });

    act(() => yCards.delete('card-1'));

    await waitFor(() => expect(useChangePrintingStore.getState().cardId).toBeNull());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
