import { Page, Locator } from '@playwright/test';
import { TESTID, PileKind, PileMoveAction } from './selectors';

/** All battlefield card nodes. */
export function boardCards(page: Page): Locator {
  return page.locator(`[data-testid="${TESTID.battlefieldCard}"]`);
}

/** A battlefield card node. Pass `id` to target a specific card; omit for "the first one". */
export function boardCard(page: Page, id?: string): Locator {
  if (id) return page.locator(`[data-testid="${TESTID.battlefieldCard}"][data-card-id="${id}"]`);
  return boardCards(page).first();
}

/**
 * The `data-card-id` of every battlefield card node currently on the board.
 *
 * Board cards must be addressed by id, never by DOM index: `boardCards().nth(n)`
 * is unstable on two axes — playing a card can add *related token* card nodes
 * (a Goblin, a Treasure — same `battlefield-card` testid, see
 * `placeCardOnBattlefield`), and node order follows Y.Map iteration, not
 * creation order. Diff this set before/after an action to find the card it
 * added (e.g. the clone from Copy/clone).
 */
export async function boardCardIds(page: Page): Promise<string[]> {
  return boardCards(page).evaluateAll((els) =>
    els.map((el) => (el as HTMLElement).dataset.cardId ?? '').filter(Boolean),
  );
}

/**
 * The react-flow wrapper around a board card. Distinct from `boardCard`: the
 * wrapper is what carries the node's *board-space* transform, which is the only
 * position two players can be compared on — each player's camera is centred on
 * their own mat, so screen coordinates differ between them for the same card.
 */
export function boardCardNode(page: Page, cardId: string): Locator {
  return page.locator(`.react-flow__node[data-id="${cardId}"]`);
}

/** Every peer's live cursor. */
export function peerCursors(page: Page): Locator {
  return page.locator(`[data-testid="${TESTID.peerCursor}"]`);
}

/**
 * Where an element sits in board space, read off its `transform`. Returns null
 * while the element has no transform yet (not mounted, or not yet positioned).
 */
export async function transformPosition(locator: Locator): Promise<{ x: number; y: number } | null> {
  const style = (await locator.getAttribute('style')) ?? '';
  const match = style.match(/translate\(\s*([-\d.]+)px\s*,\s*([-\d.]+)px\s*\)/);
  return match ? { x: Number(match[1]), y: Number(match[2]) } : null;
}

/** All battlefield token nodes. */
export function boardTokens(page: Page): Locator {
  return page.locator(`[data-testid="${TESTID.battlefieldToken}"]`);
}

/** A battlefield token node. Pass `id` to target a specific token; omit for "the first one". */
export function boardToken(page: Page, id?: string): Locator {
  if (id) return page.locator(`[data-testid="${TESTID.battlefieldToken}"][data-token-id="${id}"]`);
  return boardTokens(page).first();
}

/** A resource pile node (deck / discard / exile / hand) for a given owner. Defaults to the local player. */
export function pileTile(page: Page, kind: PileKind, ownerId?: string): Locator {
  const owner = ownerId ? `[data-pile-owner="${ownerId}"]` : '';
  return page.locator(`[data-testid="${TESTID.pile}"][data-pile-type="${kind}"]${owner}`);
}

/** The pile's count readout — `data-pile-count` lives on this nested node, not the pile tile root. */
export function pileCount(page: Page, kind: PileKind, ownerId?: string): Locator {
  return pileTile(page, kind, ownerId).locator('.pile-count');
}

/** All hand cards for the local player. */
export function handCards(page: Page): Locator {
  return page.locator(`[data-testid="${TESTID.handCard}"]`);
}

/** The scrolling strip that holds the hand cards (full-width on phone, centered on desktop). */
export function handCardsContainer(page: Page): Locator {
  return page.getByTestId(TESTID.handCardsContainer);
}

/** A hand card. Pass `id` to target a specific card; omit for "the first one". */
export function handCard(page: Page, id?: string): Locator {
  if (id) return page.locator(`[data-testid="${TESTID.handCard}"][data-card-id="${id}"]`);
  return handCards(page).first();
}

/** All health-value inputs currently on the board (one per seated player). */
export function healthInputs(page: Page): Locator {
  return page.locator(`[data-testid="${TESTID.healthValue}"]`);
}

/** The local player's health input. Assert with `toHaveValue('40')`. */
export function healthInput(page: Page): Locator {
  return healthInputs(page).first();
}

/** The pile-viewer modal, optionally scoped to a specific pile type. */
export function pileViewer(page: Page, pileType?: PileKind | 'scry'): Locator {
  const type = pileType ? `[data-pile-type="${pileType}"]` : '';
  return page.locator(`[data-testid="${TESTID.pileViewer}"]${type}`);
}

/** All cards rendered inside an open pile viewer. */
export function pileViewerCards(page: Page): Locator {
  return page.locator(`[data-testid="${TESTID.pileViewerCard}"]`);
}

/** A specific card inside an open pile viewer. */
export function pileViewerCard(page: Page, id: string): Locator {
  return page.locator(`[data-testid="${TESTID.pileViewerCard}"][data-card-id="${id}"]`);
}

/** The pile-viewer's card grid (carries the `data-rendering-complete` batch-render signal). */
export function pileViewerGrid(page: Page): Locator {
  return page.locator('.deck-pile-viewer-grid');
}

/** The selection-gated "move to…" destination bar (only present once ≥1 card is selected). */
export function pileDestinationBar(page: Page): Locator {
  return page.getByTestId(TESTID.pileDestinationBar);
}

/** The "N SELECTED" count inside the destination bar. */
export function pileDestinationCount(page: Page): Locator {
  return page.getByTestId(TESTID.pileDestinationCount);
}

/** A destination-bar target button, e.g. `pileDestinationTarget(page, 'moveToHand')`. */
export function pileDestinationTarget(page: Page, action: PileMoveAction): Locator {
  return page.getByTestId(`pile-destination-${action}`);
}

/** The "Choose Deck" trigger button. */
export function deckImportOpenButton(page: Page): Locator {
  return page.getByTestId(TESTID.deckImportOpen);
}

/** The deck import modal. */
export function deckImportModal(page: Page): Locator {
  return page.getByTestId(TESTID.deckImportModal);
}

/** The "Select a Deck" modal that "Choose Deck" opens. */
export function deckSelectionModal(page: Page): Locator {
  return page.getByTestId(TESTID.deckSelectionModal);
}

/** The search box that filters the saved-deck list. */
export function deckSearchInput(page: Page): Locator {
  return page.getByTestId(TESTID.deckSearch);
}

/** A saved-deck row in the selection modal, addressed by its deck name. */
export function savedDeckRow(page: Page, name: string): Locator {
  return deckSelectionModal(page).getByRole('heading', { name, exact: false });
}

/** The react-flow whiteboard surface (drop target for drags). */
export function whiteboard(page: Page): Locator {
  return page.locator('#whiteboard');
}

/** The card-preview popup (hover on desktop, first tap on touch). Present in
 * the DOM only while a preview is showing, so `.toBeVisible()` /
 * `.toBeHidden()` read as "preview up / gone". */
export function cardPreview(page: Page): Locator {
  return page.locator('.card-preview-popup');
}

/** The Create ▾ > Counter popover hosting the draggable KeywordTokenGrid. */
export function tokenGrid(page: Page): Locator {
  return page.locator('[data-slot="popover-content"]').filter({ hasText: 'Drag a counter onto the board' });
}

/** Draggable token templates inside the {@link tokenGrid} drawer. */
export function tokenGridItems(page: Page): Locator {
  return tokenGrid(page).locator('div[draggable="true"]');
}

/** The top menu bar. */
export function toolbar(page: Page): Locator {
  return page.getByTestId(TESTID.toolbar);
}

/** The "⋯ More" overflow trigger, visible only below the toolbar's `sm` collapse breakpoint. */
export function toolbarMoreButton(page: Page): Locator {
  return page.getByTestId(TESTID.toolbarMore);
}

/** The "Search ⌘K" command-palette launcher in the top bar. Hidden below the
 *  `sm` collapse breakpoint (the palette is a keyboard feature). */
export function commandPaletteButton(page: Page): Locator {
  return toolbar(page).getByRole('button', { name: /open command palette/i });
}

/** The ⌘K command palette dialog. */
export function commandPalette(page: Page): Locator {
  return page.getByRole('dialog', { name: /command palette/i });
}

/** The palette's search box. Addressed here so its placeholder copy is one edit. */
export function commandPaletteInput(page: Page): Locator {
  return page.getByPlaceholder(/^search actions/i);
}

/** The palette row cmdk currently has selected — the one Enter would run. */
export function selectedPaletteRow(page: Page): Locator {
  return page.locator('[cmdk-item][aria-selected="true"]');
}

/** The "Help" button in the top bar (desktop row; moves into the overflow menu on phone). */
export function helpButton(page: Page): Locator {
  return toolbar(page).getByRole('button', { name: 'Help' });
}

/** The unified Help modal (Guide + Shortcuts tabs). */
export function helpModal(page: Page): Locator {
  return page.getByRole('dialog', { name: /help & shortcuts/i });
}

/** A tab in the Help modal. */
export function helpTab(page: Page, name: 'Guide' | 'Shortcuts'): Locator {
  return helpModal(page).getByRole('tab', { name });
}

/**
 * A section button in the Help guide's left rail, addressed by its visible
 * title. The rail and the prose pane both render that title, so scope through
 * the rail's `nav` rather than matching the text loose.
 */
export function helpRailSection(page: Page, title: string): Locator {
  return helpModal(page)
    .getByRole('navigation', { name: /help sections/i })
    .getByRole('button', { name: title });
}

/**
 * A section's block in the Help guide's scrolling pane, addressed by its
 * **stable id** from `src/app/content/help/sections.ts` — never by heading text,
 * which is safe to reword (that split is the whole point of the authored ids).
 */
export function helpSection(page: Page, id: string): Locator {
  return helpModal(page).locator(`[data-help-section="${id}"]`);
}

/** The Discord button in the top bar (desktop row; moves into the overflow menu on phone). */
export function discordButton(page: Page): Locator {
  return toolbar(page).getByRole('button', { name: 'Join Discord Server' });
}

/** The Ko-fi support link in the top bar (desktop row; moves into the overflow menu on phone). */
export function kofiButton(page: Page): Locator {
  return toolbar(page).getByRole('link', { name: 'Support me on Ko-fi' });
}

/** A draggable HUD window (desktop layout only — phone replaces them with the HUD toggle stack). */
export function floatingPanel(page: Page, key: 'game-actions-toolbar' | 'action-log'): Locator {
  return page.locator(`[data-floating-panel="${key}"]`);
}

/**
 * A row in the right-click/tap game context menu, addressed by its **action id**
 * (`draw`, `drawX`, `viewPile`, …) rather than its visible label.
 *
 * Labels are not unique and cannot be made unique by regex: the deck menu shows
 * both "Draw" and "Draw X", and a row's accessible name also carries its key
 * badge — so the plain Draw row reads "Draw C", which is the same
 * label-space-character shape as "Draw X". Match on identity instead.
 */
export function contextMenuRow(page: Page, action: string): Locator {
  return page.locator(`[role="menuitem"][data-action="${action}"]`);
}

/** The game-actions button row (hosted by the desktop FloatingPanel or the phone HUD stack). */
export function gameActionsContent(page: Page): Locator {
  return page.getByTestId(TESTID.gameActionsToolbar);
}

/** Phone HUD stack: the game-actions panel toggle (top-left column, phone layout only). */
export function phoneHudGameActionsToggle(page: Page): Locator {
  return page.getByTestId(TESTID.phoneHudGameActionsToggle);
}

/** Phone HUD stack: the action-log panel toggle (top-left column, phone layout only). */
export function phoneHudActionLogToggle(page: Page): Locator {
  return page.getByTestId(TESTID.phoneHudActionLogToggle);
}

/** The settings gear button on the board (bottom-left desktop, top-right phone). */
export function settingsButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Open settings' });
}

/**
 * A category in the Settings modal's sidebar nav (Profile, Display, Gameplay,
 * Advanced, About — see src/features/settings/sections.tsx). Exact-matched:
 * "About" would otherwise also hit rows inside a panel.
 */
export function settingsNavButton(page: Page, label: string): Locator {
  return page.getByRole('button', { name: label, exact: true });
}

/** Settings > Profile > Display name. */
export function playerNameInput(page: Page): Locator {
  return page.getByRole('textbox', { name: 'Display name' });
}

/** Settings > Profile > Player color. A native color input has no role. */
export function playerColorInput(page: Page): Locator {
  return page.getByLabel('Player color');
}

/** react-flow's zoom controls (same corner as the settings button). */
export function zoomControls(page: Page): Locator {
  return page.locator('.react-flow__controls');
}

/** The room connection-status indicator (dot + label). */
export function connectionStatus(page: Page): Locator {
  return page.getByTestId(TESTID.connectionStatus);
}

/** The "copy room link" button. */
export function roomLinkButton(page: Page): Locator {
  return page.getByTestId(TESTID.roomLink);
}

/** The "new game" button that opens a fresh room. */
export function newGameButton(page: Page): Locator {
  return page.getByTestId(TESTID.newGameButton);
}

/** The screen shown instead of the game when this room is already open in another tab. */
export function duplicateTabNotice(page: Page): Locator {
  return page.getByRole('heading', { name: /open in another tab/i });
}

/** The duplicate-tab screen's escape hatch: claim the room from the tab holding it. */
export function playHereButton(page: Page): Locator {
  return page.getByRole('button', { name: /play here instead/i });
}

// ── Onboarding tour ──────────────────────────────────────────────────────────

/** The tour's root. Carries `data-tour-step` so a spec can assert *which* step is up. */
export function tourOverlay(page: Page): Locator {
  return page.getByTestId(TESTID.tourOverlay);
}

/** The id of the step currently being shown, or null when no tour is running. */
export async function currentTourStep(page: Page): Promise<string | null> {
  const overlay = tourOverlay(page);
  if ((await overlay.count()) === 0) return null;
  return overlay.getAttribute('data-tour-step');
}

/** The speech bubble carrying the current step's copy. */
export function tourBubble(page: Page): Locator {
  return page.getByTestId(TESTID.tourBubble);
}

/** Where the bubble sits: `aboveHand` (with a tail) or `top`. */
export async function tourPlacement(page: Page): Promise<string | null> {
  const overlay = tourOverlay(page);
  if ((await overlay.count()) === 0) return null;
  return overlay.getAttribute('data-tour-placement');
}

/** The ring drawn around the control a step is about (only the room-link button). */
export function tourHalo(page: Page): Locator {
  return page.getByTestId(TESTID.tourHalo);
}

/** Which way the bubble's tail points: 'up', 'down', or 'none'. */
export async function tourTail(page: Page): Promise<string | null> {
  const overlay = tourOverlay(page);
  if ((await overlay.count()) === 0) return null;
  return overlay.getAttribute('data-tour-tail');
}

export function tourSkipButton(page: Page): Locator {
  return page.getByTestId(TESTID.tourSkip);
}

/** Rendered on informational steps, and while paging back through finished ones. */
export function tourNextButton(page: Page): Locator {
  return page.getByTestId(TESTID.tourNext);
}

export function tourBackButton(page: Page): Locator {
  return page.getByTestId(TESTID.tourBack);
}

/** Settings > About > Replay tour. */
export function replayTourButton(page: Page): Locator {
  return page.getByTestId(TESTID.replayTour);
}

/**
 * Foil overlays currently drawn anywhere on the page.
 *
 * The overlay is `aria-hidden` decoration with no text, so there is no role or
 * accessible name to reach it by — a testid is the honest option here rather
 * than a CSS-class selector that would break on any styling change.
 */
export function foilOverlays(page: Page): Locator {
  return page.getByTestId(TESTID.foilOverlay);
}

/** The foil overlay inside one battlefield card, addressed by card id. */
export function boardCardFoil(page: Page, cardId: string): Locator {
  return boardCard(page, cardId).getByTestId(TESTID.foilOverlay);
}

/** The foil overlay inside one hand card, addressed by card id. */
export function handCardFoil(page: Page, cardId: string): Locator {
  return handCard(page, cardId).getByTestId(TESTID.foilOverlay);
}

/** The foil overlay inside one pile-viewer tile, addressed by card id. */
export function pileViewerCardFoil(page: Page, cardId: string): Locator {
  return pileViewerCard(page, cardId).getByTestId(TESTID.foilOverlay);
}
