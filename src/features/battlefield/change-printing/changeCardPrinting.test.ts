/**
 * changeCardPrinting swaps a board card's printing in Yjs. Real Y.Doc + Player
 * (seedGame); nothing to fake — the Scryfall fetch happens in the dialog.
 */
import { describe, it, expect } from 'vitest';
import type * as Y from 'yjs';
import { useGameInstance } from '@/app/stores/gameInstanceStore';
import { seedGame } from '@/test/seedGame';
import { makeCard } from '@/test/factories';
import { YDOC_CARDS_ON_BOARD } from '@/constants';
import { getActionLog } from '@/features/action-log/actionLog';
import type { ScryfallCard } from '@/infrastructure/cards';
import type { WhiteboardCard } from '../types';
import { canChangePrinting, changeCardPrinting } from './changeCardPrinting';

const ALT_PRINTING: ScryfallCard = {
  id: 'sol-ring-ltc',
  name: 'Sol Ring',
  type_line: 'Artifact',
  oracle_text: '{T}: Add {C}{C}.',
  set: 'ltc',
  set_name: 'Tales of Middle-earth Commander',
  collector_number: '284',
  image_uris: { normal: 'https://img.test/ltc-284.jpg' },
};

function lastLogEntry(yDoc: Y.Doc) {
  const log = getActionLog(yDoc);
  return log.get(log.length - 1);
}

function setup(overrides: Partial<WhiteboardCard> = {}) {
  const { yDoc, player, playerId } = seedGame();
  useGameInstance.getState().setYDoc(yDoc);
  useGameInstance.getState().setPlayer(player);
  useGameInstance.getState().setPlayerId(playerId);
  const yCards = yDoc.getMap<WhiteboardCard>(YDOC_CARDS_ON_BOARD);
  const card: WhiteboardCard = {
    ...makeCard({
      id: 'card-1',
      name: 'Sol Ring',
      scryfallId: 'sol-ring-c21',
      images: { front: { normal: 'https://img.test/c21.jpg' }, back: null },
    }),
    x: 120,
    y: 80,
    isTapped: true,
    counters: [2],
    isFoil: true,
    foil: 'nebula',
    zIndex: 7,
    ownerId: playerId,
    ...overrides,
  };
  yCards.set(card.id, card);
  return { yDoc, yCards, playerId };
}

describe('changeCardPrinting', () => {
  it('swaps the art and Scryfall id and keeps the card where and how it was', () => {
    const { yCards } = setup();

    changeCardPrinting('card-1', ALT_PRINTING);

    const card = yCards.get('card-1')!;
    expect(card.scryfallId).toBe('sol-ring-ltc');
    expect(card.images?.front?.normal).toBe('https://img.test/ltc-284.jpg');
    expect(card).toMatchObject({
      x: 120, y: 80, isTapped: true, counters: [2], isFoil: true, foil: 'nebula', zIndex: 7,
    });
  });

  it('logs the new printing for the table', () => {
    const { yDoc } = setup();

    changeCardPrinting('card-1', ALT_PRINTING);

    const entry = lastLogEntry(yDoc);
    expect(entry.type).toBe('change_printing');
    expect(entry.text).toBe('changed Sol Ring to the Tales of Middle-earth Commander printing (#284)');
  });

  it("names the owner when changing an opponent's card", () => {
    const { yDoc } = setup({ ownerId: 'opponent' });

    changeCardPrinting('card-1', ALT_PRINTING);

    expect(lastLogEntry(yDoc).text).toMatch(/^changed .+'s Sol Ring to the/);
  });

  it('does nothing when the chosen printing is the current one', () => {
    const { yDoc, yCards } = setup();
    const before = getActionLog(yDoc).length;

    changeCardPrinting('card-1', { ...ALT_PRINTING, id: 'sol-ring-c21' });

    expect(yCards.get('card-1')!.images?.front?.normal).toBe('https://img.test/c21.jpg');
    expect(getActionLog(yDoc).length).toBe(before);
  });

  it('refuses a hidden face-down card, whose identity the change would reveal', () => {
    const { yCards } = setup({ isFlipped: true });

    changeCardPrinting('card-1', ALT_PRINTING);

    expect(yCards.get('card-1')!.scryfallId).toBe('sol-ring-c21');
  });
});

describe('canChangePrinting', () => {
  // A single-faced card: no back image, so flipping it hides it.
  const base = {
    ...makeCard({ name: 'Sol Ring', images: { front: { normal: 'a' }, back: null } }),
    zIndex: 1,
    ownerId: 'p',
  };

  it('allows a face-up card and a transformed double-faced card (its back is public)', () => {
    expect(canChangePrinting(base)).toBe(true);
    expect(canChangePrinting({
      ...base, isFlipped: true, images: { front: { normal: 'a' }, back: { normal: 'b' } },
    })).toBe(true);
  });

  it('refuses a hidden face-down card, a nameless card, and a missing one', () => {
    expect(canChangePrinting({ ...base, isFlipped: true })).toBe(false);
    expect(canChangePrinting({ ...base, name: undefined })).toBe(false);
    expect(canChangePrinting(undefined)).toBe(false);
  });
});
