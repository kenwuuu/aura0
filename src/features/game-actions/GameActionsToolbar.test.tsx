import { describe, it, expect } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GameActionsToolbar, defaultPanelPosition } from './GameActionsToolbar';
import { renderWithGame } from '@/test/harness';
import { getActionLog } from '@/features/action-log/actionLog';
import { useTokenCardSearchStore } from './tokenCardSearchStore';
import { YDOC_CARDS_ON_BOARD } from '@/constants';
import type { WhiteboardCard } from '@/features/battlefield/types';

/**
 * GameActionsToolbar is a thin view over the one game-action catalog: it reads
 * its rows from `getToolbarActions(surface)` and routes clicks through
 * `dispatchGameAction`, the same entry point the keyboard and context menus
 * use. Each action's behavior is covered at the logic tier
 * (`hotkeys/gameActions.test.ts`), and the catalog's own invariants in
 * `hotkeys/hotkeys.test.ts`; these tests only confirm the wiring seam — one
 * representative action per surface (button, Actions dropdown, Create
 * dropdown) reaches the shared dispatcher through real clicks.
 */
describe('GameActionsToolbar', () => {
  it('renders nothing until the game instance is seeded', () => {
    render(<GameActionsToolbar />);
    expect(screen.queryByTestId('game-actions-toolbar')).not.toBeInTheDocument();
  });

  it('toolbar button: Draw draws a card via the seeded player', async () => {
    const user = userEvent.setup();
    const { player } = renderWithGame(<GameActionsToolbar />, {
      deck: [{ id: 'c1' } as any],
    });

    await user.click(screen.getByRole('button', { name: 'Draw' }));

    expect(player.getState().hand).toHaveLength(1);
  });

  it('toolbar button: Untap All untaps the player\'s tapped board cards and logs it', async () => {
    const user = userEvent.setup();
    const { yDoc, playerId } = renderWithGame(<GameActionsToolbar />);
    const yCards = yDoc.getMap<WhiteboardCard>(YDOC_CARDS_ON_BOARD);
    yCards.set('card-1', {
      id: 'card-1', cardNumber: 1, x: 0, y: 0, rotation: 0, isTapped: true, isFlipped: false,
      counters: [], zIndex: 1, ownerId: playerId,
    });

    await user.click(screen.getByRole('button', { name: 'Untap All' }));

    expect(yCards.get('card-1')!.isTapped).toBe(false);
    const log = getActionLog(yDoc).toArray();
    expect(log.some((e) => e.type === 'untap_all')).toBe(true);
  });

  /**
   * Regression from unifying the registries: the toolbar used to carry its own
   * `mulligan` implementation that called `player.mulligan()` outright, while
   * the M key and the deck menu — the other two views of the same action — went
   * through `triggerConfirmation` first. Now that all three dispatch the one
   * executor, the toolbar asks too. That the confirm is required is the point of
   * this test, not incidental setup.
   */
  it('Actions dropdown: Mulligan confirms first, then draws a fresh 7-card hand', async () => {
    const user = userEvent.setup();
    const { player } = renderWithGame(<GameActionsToolbar />, {
      deck: Array.from({ length: 20 }, (_, i) => ({ id: `c${i}` }) as any),
    });

    await user.click(screen.getByRole('button', { name: /Actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mulligan' }));

    expect(await screen.findByText(/Mulligan\? Draws 7 new cards\./i)).toBeInTheDocument();
    expect(player.getState().hand, 'nothing should happen before confirming').toHaveLength(0);

    // ConfirmationDialog is keyboard-driven: its `confirmKey` for mulligan is M.
    await user.keyboard('m');

    await waitFor(() => expect(player.getState().hand).toHaveLength(7));
  });

  it('Create dropdown: Token Card opens the token card search store', async () => {
    const user = userEvent.setup();
    renderWithGame(<GameActionsToolbar />);

    await user.click(screen.getByRole('button', { name: /Create/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Token Card' }));

    expect(useTokenCardSearchStore.getState().isOpen).toBe(true);
  });

  it('logs a pass_turn entry when Pass is clicked, without touching player state', async () => {
    const user = userEvent.setup();
    const { yDoc, player } = renderWithGame(<GameActionsToolbar />);
    const healthBefore = player.getState().health;

    await user.click(screen.getByRole('button', { name: 'Pass' }));

    const log = getActionLog(yDoc).toArray();
    expect(log.some((e) => e.type === 'pass_turn')).toBe(true);
    expect(player.getState().health).toBe(healthBefore);
  });

  /**
   * Reset Deck wipes the board, every pile and your health. It sits at the
   * bottom of Actions ▾ directly under ordinary rows like Shuffle, so colour is
   * the only thing separating "reorder my library" from "throw the game away".
   * `destructive` is a catalog property, so the toolbar has to honour it the
   * same way the context menu already does.
   */
  it('Actions dropdown: Reset Deck is styled destructive, ordinary rows are not', async () => {
    const user = userEvent.setup();
    renderWithGame(<GameActionsToolbar />);

    await user.click(screen.getByRole('button', { name: /Actions/ }));

    expect(await screen.findByRole('menuitem', { name: 'Reset Deck' }))
      .toHaveAttribute('data-variant', 'destructive');
    expect(screen.getByRole('menuitem', { name: 'Shuffle' }))
      .toHaveAttribute('data-variant', 'default');
  });

  /**
   * Regression: the "Token" create item hosts a popover (the drag-to-board
   * keyword grid) rather than performing an action. It once used a
   * `PopoverTrigger` wrapped around the `DropdownMenuItem` while *also*
   * toggling `open` from `onSelect` — two handlers on one click, netting out to
   * "never opens". It is now a `PopoverAnchor` (position only, no click
   * behavior). Assert the grid is actually reachable.
   */
  it('Create dropdown: Counter opens the keyword-token popover and keeps the menu open', async () => {
    const user = userEvent.setup();
    renderWithGame(<GameActionsToolbar />);

    await user.click(screen.getByRole('button', { name: /Create/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Counter' }));

    expect(await screen.findByText(/drag a counter onto the board/i)).toBeInTheDocument();
    // The item `preventDefault`s its own select so the dropdown survives —
    // otherwise the popover would open and its anchor would vanish underneath it.
    expect(screen.getByRole('menuitem', { name: 'Token Card' })).toBeInTheDocument();
  });

  /**
   * Regression: these dropdowns are `modal={false}` (an item can open a Dialog,
   * and two modal layers fight over `document.body`'s pointer-events). The cost
   * is that Radix's freshly-mounted dismiss layer used to treat the click that
   * *reopens* the trigger as an outside interaction and close the menu again —
   * so after selecting any item, the next click on "Actions" did nothing.
   * `keepTriggerInteractionsInside` fixes it. Reveal Hand is the sharpest case:
   * it's the only stateful item, so a user genuinely reopens the menu to toggle
   * it back off.
   */
  it('Actions dropdown: reopens after an item was selected, so Reveal Hand can be toggled back off', async () => {
    const user = userEvent.setup();
    const { player } = renderWithGame(<GameActionsToolbar />);

    await user.click(screen.getByRole('button', { name: /Actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Reveal Hand' }));
    expect(player.getAllowViewHand()).toBe(true);

    // The reopen is the regression: this click used to be swallowed.
    await user.click(screen.getByRole('button', { name: /Actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Reveal Hand' }));

    expect(player.getAllowViewHand()).toBe(false);
  });
});
describe('defaultPanelPosition', () => {
  it('centers the panel over the top of the board on wide screens', () => {
    expect(defaultPanelPosition(1440)).toEqual({ x: 525, y: 60 });
    expect(defaultPanelPosition(1920)).toEqual({ x: 765, y: 60 });
  });

  it("stops short of the room-link corner, where the tour's invite bubble hangs", () => {
    // Centered would be x=445, whose right edge (835) runs under the bubble (x≈780).
    expect(defaultPanelPosition(1280)).toEqual({ x: 370, y: 60 });
  });

  it('never starts on top of the action-log column', () => {
    expect(defaultPanelPosition(900)).toEqual({ x: 296, y: 60 });
  });
});
