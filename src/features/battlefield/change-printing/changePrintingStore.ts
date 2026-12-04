/**
 * Which board card the "Change printing" picker is open for, if any.
 *
 * A request store like tokenCardSearchStore: the menu row's executor opens it
 * without a component ref, and ChangePrintingDialog (mounted once in App)
 * renders from it. It holds only the card id — the card itself is read from
 * Yjs, so the picker never works from a stale copy.
 */
import { create } from 'zustand';

interface ChangePrintingStore {
  cardId: string | null;
  open: (cardId: string) => void;
  close: () => void;
}

export const useChangePrintingStore = create<ChangePrintingStore>((set) => ({
  cardId: null,
  open: (cardId) => set({ cardId }),
  close: () => set({ cardId: null }),
}));
