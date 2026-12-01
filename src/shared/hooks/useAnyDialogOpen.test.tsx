import { describe, it, expect } from 'vitest';
import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/shared/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { useAnyDialogOpen } from './useAnyDialogOpen';

function Probe() {
  return <span data-testid="probe">{useAnyDialogOpen() ? 'open' : 'closed'}</span>;
}

describe('useAnyDialogOpen', () => {
  it('flips while a real Radix dialog is mounted', async () => {
    const { rerender } = render(
      <>
        <Probe />
        <Dialog open={false}>
          <DialogContent>
            <DialogTitle>Select a Deck</DialogTitle>
            <DialogDescription>Pick one</DialogDescription>
          </DialogContent>
        </Dialog>
      </>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('closed');

    rerender(
      <>
        <Probe />
        <Dialog open>
          <DialogContent>
            <DialogTitle>Select a Deck</DialogTitle>
            <DialogDescription>Pick one</DialogDescription>
          </DialogContent>
        </Dialog>
      </>,
    );
    expect(await screen.findByText('open')).toBeInTheDocument();
  });

  it('ignores popovers, which are part of play rather than an interruption', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Probe />
        <Popover>
          <PopoverTrigger>menu</PopoverTrigger>
          <PopoverContent>Tap</PopoverContent>
        </Popover>
      </>,
    );

    await user.click(screen.getByRole('button', { name: 'menu' }));

    expect(await screen.findByText('Tap')).toBeInTheDocument();
    expect(screen.getByTestId('probe')).toHaveTextContent('closed');
  });

  it('notices a dialog portalled straight into body after mount', async () => {
    const { result } = renderHook(() => useAnyDialogOpen());
    expect(result.current).toBe(false);

    const portal = document.createElement('div');
    portal.innerHTML = '<div role="alertdialog">Start a new game?</div>';
    await act(async () => {
      document.body.appendChild(portal);
    });
    expect(result.current).toBe(true);

    await act(async () => {
      portal.remove();
    });
    expect(result.current).toBe(false);
  });

  it('does nothing when disabled', () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="d" role="dialog"></div>');
    const { result } = renderHook(() => useAnyDialogOpen(false));
    expect(result.current).toBe(false);
    document.getElementById('d')?.remove();
  });
});
