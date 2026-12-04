/**
 * Swap a board card to another printing of the same card.
 *
 * A complete semantic action: it rewrites only the fields that describe the
 * printing (art, Scryfall id, and the text fields that come with them) and
 * keeps everything about the card's place in the game — position, tap/sick,
 * face-down state, counters, owner, foil. Everyone at the table sees the new
 * art, since the write goes to the shared board map, and the log says so.
 */
import { useGameInstance } from '@/app/stores/gameInstanceStore';
import { YDOC_CARDS_ON_BOARD } from '@/constants';
import { logAction } from '@/features/action-log/actionLog';
import { isHiddenFacedown } from '../nodes/cardNodeLogic';
import { toCard, type ScryfallCard } from '@/infrastructure/cards';
import { resolvePlayerName } from '@/shared/utils/resolvePlayerName';
import type { WhiteboardCard } from '../types';

/** Whether a board card can offer the picker: it must have a name to search
 * printings by, and must not be a face-down card whose identity is hidden —
 * the picker shows the card's printings, which would reveal it. A transformed
 * double-faced card is flipped but public, so it qualifies. */
export function canChangePrinting(card: WhiteboardCard | undefined): card is WhiteboardCard {
  return !!card?.name && !isHiddenFacedown(card);
}

export function changeCardPrinting(cardId: string, printing: ScryfallCard): void {
  const { yDoc, playerId } = useGameInstance.getState();
  if (!yDoc || !playerId) return;
  const yCards = yDoc.getMap<WhiteboardCard>(YDOC_CARDS_ON_BOARD);
  const card = yCards.get(cardId);
  if (!canChangePrinting(card) || card.scryfallId === printing.id) return;

  const next = toCard(printing);
  yCards.set(cardId, {
    ...card,
    name: next.name,
    type_line: next.type_line,
    oracleText: next.oracleText,
    images: next.images,
    scryfallId: next.scryfallId,
  });

  const where = printing.set_name
    ? ` to the ${printing.set_name} printing${printing.collector_number ? ` (#${printing.collector_number})` : ''}`
    : ' to another printing';
  const owner = card.ownerId === playerId ? null : resolvePlayerName(yDoc, card.ownerId);
  logAction(yDoc, {
    actorId: playerId,
    type: 'change_printing',
    text: owner
      ? `changed ${owner}'s ${card.name}${where}`
      : `changed ${card.name}${where}`,
  });
}
