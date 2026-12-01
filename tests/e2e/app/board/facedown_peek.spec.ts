import { expect, test } from '../../fixtures';
import { Page } from '@playwright/test';
import {
  boardCardIds,
  boardCardNode,
  cardPreview,
  openPileViewer,
  parkMouseAwayFromBoard,
  pileViewerCards,
  realMouseMoveTo,
  waitForPileViewerReady,
} from '../../harness';

/**
 * Reported on Discord: a player setting cards aside face down (Necropotence)
 * found that merely hovering one showed its front. Seeing your own hidden card
 * must be deliberate: hover previews the back, and Peek (E, or the menu) shows
 * the front, locally, until the cursor moves off.
 */

/** Play the deck's second card to the board face down; returns its board id. */
async function playFacedownFromDeck(page: Page): Promise<string> {
  const before = new Set(await boardCardIds(page));
  await openPileViewer(page, 'deck');
  await waitForPileViewerReady(page);
  await pileViewerCards(page).nth(1).click({ button: 'right' });
  await page.getByRole('menuitem', { name: /^Play to board facedown/ }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Search Deck' })).toBeHidden();
  const added = (await boardCardIds(page)).filter((id) => !before.has(id));
  expect(added).toHaveLength(1);
  return added[0];
}

async function hoverCard(page: Page, id: string): Promise<void> {
  const box = await boardCardNode(page, id).boundingBox();
  if (!box) throw new Error(`board card ${id} has no box`);
  await realMouseMoveTo(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
}

const previewImage = (page: Page) => cardPreview(page).getByRole('img');

test('hovering your own face-down card previews its back, not its front', async ({ page }) => {
  const id = await playFacedownFromDeck(page);
  await parkMouseAwayFromBoard(page);

  await hoverCard(page, id);

  await expect(cardPreview(page)).toBeVisible();
  await expect(previewImage(page)).toHaveAttribute('alt', 'Card Back');
});

test('E peeks at the hovered face-down card, and moving off hides it again', async ({ page }) => {
  const id = await playFacedownFromDeck(page);
  await parkMouseAwayFromBoard(page);
  await hoverCard(page, id);
  await expect(previewImage(page)).toHaveAttribute('alt', 'Card Back');

  await page.keyboard.press('e');

  await expect(previewImage(page)).not.toHaveAttribute('alt', 'Card Back');
  // The board itself never changes: it's still face down for everyone.
  await expect(boardCardNode(page, id).getByAltText('Card Back')).toBeVisible();

  await parkMouseAwayFromBoard(page);
  await hoverCard(page, id);
  await expect(previewImage(page)).toHaveAttribute('alt', 'Card Back');
});

test('right-click offers Peek on your own face-down card', async ({ page }) => {
  const id = await playFacedownFromDeck(page);

  await boardCardNode(page, id).click({ button: 'right' });

  await expect(page.getByRole('menuitem', { name: /^Peek/ })).toBeVisible();
});
