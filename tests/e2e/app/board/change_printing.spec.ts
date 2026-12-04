import { expect, test } from '../../fixtures';
import { mockScryfallPrintings, openCardMenu, playCreature } from '../../harness';

/**
 * "Change printing" end to end: the menu row opens the picker, the picker
 * lists what Scryfall returned (mocked), and choosing one swaps the art of the
 * card on the board. Unit tests cover the Yjs write and the picker's states;
 * this proves the row, the dialog over the board, and the re-render connect.
 */
test('right-click → Change printing swaps the board card to the chosen printing', async ({ page }) => {
  await mockScryfallPrintings(page, [
    { id: 'print-new', set_name: 'Reality Fracture', collector_number: '7' },
    { id: 'print-old', set_name: 'Alpha', collector_number: '161' },
  ]);
  const card = await playCreature(page);

  await openCardMenu(page, card);
  await page.getByRole('menuitem', { name: /^Change printing/ }).click();

  const picker = page.getByRole('dialog', { name: 'Change printing' });
  await expect(picker).toBeVisible();
  await picker.getByRole('button', { name: /^Alpha · #161/ }).click();

  await expect(picker).not.toBeVisible();
  await expect(card.locator('img')).toHaveAttribute('src', 'https://printings.test/print-old.jpg');
});
