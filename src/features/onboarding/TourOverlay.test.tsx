import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog';
import { TourOverlay } from './TourOverlay';
import { useTourStore } from './tourStore';

vi.mock('@/infrastructure/analytics/PosthogFunctions', () => ({
  trackTourStarted: vi.fn(),
  trackTourStepViewed: vi.fn(),
  trackTourStepCompleted: vi.fn(),
  trackTourCompleted: vi.fn(),
  trackTourSkipped: vi.fn(),
  registerTourOutcome: vi.fn(),
}));

function startTour() {
  useTourStore.getState().start({
    tourId: 'intro',
    variant: 'control',
    layout: 'desktop',
    readCounts: () => ({ handSize: 7, boardCardCount: 0, tappedCardCount: 0 }),
  });
}

function Screen({ dialogOpen }: { dialogOpen: boolean }) {
  return (
    <>
      <TourOverlay />
      <Dialog open={dialogOpen}>
        <DialogContent>
          <DialogTitle>Start a New Game?</DialogTitle>
          <DialogDescription>This opens a new room.</DialogDescription>
          <button type="button">New Game</button>
        </DialogContent>
      </Dialog>
    </>
  );
}

describe('TourOverlay', () => {
  beforeEach(startTour);
  afterEach(() => useTourStore.setState({ active: false, stepIndex: 0, furthestIndex: 0 }));

  it('shows the coach mark during play', () => {
    render(<Screen dialogOpen={false} />);

    expect(screen.getByRole('status', { name: 'Onboarding tip' })).toBeInTheDocument();
  });

  it("steps aside while a dialog is open, so it can't cover the dialog's buttons", async () => {
    const { rerender } = render(<Screen dialogOpen={false} />);

    rerender(<Screen dialogOpen />);
    expect(await screen.findByRole('button', { name: 'New Game' })).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Onboarding tip' })).not.toBeInTheDocument();

    rerender(<Screen dialogOpen={false} />);
    // Same step, same place: closing the dialog just brings it back.
    expect(await screen.findByRole('status', { name: 'Onboarding tip' })).toBeInTheDocument();
    expect(useTourStore.getState().stepIndex).toBe(0);
  });
});
