import { describe, it, expect, beforeEach } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as Y from 'yjs';
import { CardNode } from './CardNode';
import { renderNode } from '@/test/nodeHarness';
import { makeCard } from '@/test/factories';
import { YDOC_CARDS_ON_BOARD, YDOC_KEYWORD_TOKENS, DEFAULT_CARD_BACK } from '@/constants';
import { useCardPreviewStore } from '@/features/card-preview/cardPreviewStore';
import { useHotkeyStore } from '@/app/stores/hotkeyStore';
import { useContextMenuStore } from '@/features/hotkeys/contextMenuStore';
import { __setLastPointerTypeForTest } from '@/shared/pointerInput';
import type { Card } from '@/features/player/types';

// Default the input modality to mouse so hover paths run; individual touch
// tests override it. Keeps the store state from leaking between cases.
beforeEach(() => {
  __setLastPointerTypeForTest('mouse');
  useCardPreviewStore.getState().hide();
  useContextMenuStore.setState({ isOpen: false, target: null, x: 0, y: 0 });
});

/**
 * Characterization tests for CardNode's CURRENT behavior, written before the
 * planned extraction of the face/rotation logic into pure functions. They assert
 * observable behavior (image + alt shown, hover drives the preview store,
 * right-click opens the hotkey menu) so they stay green across that extraction
 * and prove it changed nothing. See tests/testing-react.md.
 */

const PLAYER = 'p1';
const NODE_ID = 'bolt';

/** Build CardNode's `data` bag: a card plus the maps/ids the handlers close over.
 * `ownerId` defaults to the local player; pass an opponent id to test enemy cards. */
function cardNodeData(card: Card, yCards: Y.Map<unknown>, yTokens: Y.Map<unknown>, ownerId = PLAYER) {
  return { ...card, zIndex: 0, ownerId, yCards, yTokens, localPlayerId: PLAYER };
}

/** Render CardNode with fresh Yjs maps; returns them so a test can drive Yjs.
 * The plain whiteboard card is seeded into `yCards` (as production does) so
 * `showPreview`'s `yCards.get(id)` resolves the current card state. */
function renderCard(card: Card, ownerId = PLAYER) {
  const yDoc = new Y.Doc();
  const yCards = yDoc.getMap(YDOC_CARDS_ON_BOARD);
  const yTokens = yDoc.getMap(YDOC_KEYWORD_TOKENS);
  yCards.set(NODE_ID, { ...card, zIndex: 0, ownerId });
  const result = renderNode(CardNode, cardNodeData(card, yCards, yTokens, ownerId), {
    playerId: PLAYER,
    nodeProps: { id: NODE_ID },
  });
  return { ...result, yCards, yTokens };
}

describe('CardNode — face rendering', () => {
  it('shows the front image with the card name as alt when not flipped', () => {
    renderCard(makeCard({ name: 'Lightning Bolt', images: { front: { normal: 'front.png' } } }));

    const img = screen.getByAltText('Lightning Bolt');
    expect(img).toHaveAttribute('src', 'front.png');
  });

  it('shows the card back when flipped', () => {
    renderCard(
      makeCard({
        name: 'Lightning Bolt',
        isFlipped: true,
        images: { front: { normal: 'front.png' }, back: { normal: 'back.png' } },
      }),
    );

    const img = screen.getByAltText('Card Back');
    expect(img).toHaveAttribute('src', 'back.png');
  });

  it('falls back to the default card back when flipped with no back image', () => {
    renderCard(
      makeCard({ isFlipped: true, images: { front: { normal: 'front.png' } } }),
    );

    expect(screen.getByAltText('Card Back')).toHaveAttribute('src', DEFAULT_CARD_BACK);
  });

  it('renders a #cardNumber placeholder when the front image is missing', () => {
    renderCard(makeCard({ cardNumber: 7, images: { front: null, back: { normal: 'back.png' } } }));

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByText('#7')).toBeInTheDocument();
  });
});

describe('CardNode — tap rotation', () => {
  // Transitional: rotation is an inline transform with no accessible handle. This
  // node-level guard is superseded by the pure resolveCardRotation() unit test
  // once the math is extracted; kept here to pin the wiring through extraction.
  it('rotates 90° when tapped', () => {
    const { container } = renderCard(makeCard({ isTapped: true, rotation: 0 }));
    expect(container.firstChild).toHaveStyle({ transform: 'rotate(90deg)' });
  });

  it('adds tap rotation on top of the card rotation', () => {
    const { container } = renderCard(makeCard({ isTapped: true, rotation: 90 }));
    expect(container.firstChild).toHaveStyle({ transform: 'rotate(180deg)' });
  });
});

describe('CardNode — hover drives the card preview', () => {
  it('shows the card in the preview store on hover and hides it on leave', async () => {
    const user = userEvent.setup();
    const { container } = renderCard(makeCard({ name: 'Lightning Bolt' }));
    const frame = container.firstChild as Element;

    await user.hover(frame);
    expect(useCardPreviewStore.getState().isVisible).toBe(true);
    expect(useCardPreviewStore.getState().card?.name).toBe('Lightning Bolt');
    expect(useHotkeyStore.getState().hoverTarget).toEqual({ kind: 'battlefield', id: NODE_ID });

    await user.unhover(frame);
    expect(useCardPreviewStore.getState().isVisible).toBe(false);
    expect(useHotkeyStore.getState().hoverTarget).toBeNull();
  });

  it('hovering your own hidden face-down card previews its back: peeking is deliberate', async () => {
    // Reported from Discord: hovering a card set aside face down (Necropotence)
    // showed its front. Hover must never reveal it; Peek (hotkey/menu) does.
    const user = userEvent.setup();
    const { container } = renderCard(
      makeCard({ name: 'Bolt', isFlipped: true, images: { front: { normal: 'front.png' } } }),
    );

    await user.hover(container.firstChild as Element);

    const preview = useCardPreviewStore.getState();
    expect(preview.isVisible).toBe(true);
    expect(preview.card?.isFlipped).toBe(true);
  });

  it('previews a double-faced card back as-is (a real, public face)', async () => {
    const user = userEvent.setup();
    const { container } = renderCard(
      makeCard({ isFlipped: true, images: { front: { normal: 'front.png' }, back: { normal: 'back.png' } } }),
    );

    await user.hover(container.firstChild as Element);

    expect(useCardPreviewStore.getState().card?.isFlipped).toBe(true);
  });

  it("never reveals an opponent's hidden face-down card (no leak)", async () => {
    const user = userEvent.setup();
    const { container } = renderCard(
      makeCard({ isFlipped: true, images: { front: { normal: 'front.png' } } }),
      'opponent',
    );

    await user.hover(container.firstChild as Element);

    expect(useCardPreviewStore.getState().card?.isFlipped).toBe(true);
  });

  it('does not drive the preview on a synthetic mouseenter when the last input was touch', () => {
    __setLastPointerTypeForTest('touch');
    const { container } = renderCard(makeCard({ name: 'Lightning Bolt' }));

    // A touch tap fires a synthetic mouseenter with no matching mouseleave; it
    // must not open the preview (the tap machine owns that instead).
    fireEvent.mouseEnter(container.firstChild as Element);

    expect(useCardPreviewStore.getState().isVisible).toBe(false);
  });
});

describe('CardNode — right-click opens the context menu', () => {
  it('opens the battlefield context menu for this card', () => {
    const { container } = renderCard(makeCard({ name: 'Lightning Bolt' }));

    fireEvent.contextMenu(container.firstChild as Element);

    const menu = useContextMenuStore.getState();
    expect(menu.isOpen).toBe(true);
    expect(menu.target).toEqual({ kind: 'battlefieldCard', id: NODE_ID });
  });
});
