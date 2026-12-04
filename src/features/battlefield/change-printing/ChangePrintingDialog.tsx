/**
 * ChangePrintingDialog
 *
 * The picker behind a board card's "Change printing" menu row: every printing
 * of the card from Scryfall, newest first, as a grid of card images. Choosing
 * one applies it with `changeCardPrinting` and closes.
 *
 * Mounted once in App and driven by `useChangePrintingStore`, like
 * TokenCardSearchModal. The card is read from Yjs while open, so if it leaves
 * the board (someone else moves it) the picker closes instead of writing to a
 * card that's gone.
 */
import { useEffect, useState } from 'react';
import { Alert, AlertDescription } from '@/shared/ui/alert';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { useGameInstance } from '@/app/stores/gameInstanceStore';
import { YDOC_CARDS_ON_BOARD } from '@/constants';
import type { CardLookupService, ScryfallCard } from '@/infrastructure/cards';
import type { WhiteboardCard } from '../types';
import { useChangePrintingStore } from './changePrintingStore';
import { canChangePrinting, changeCardPrinting } from './changeCardPrinting';

interface ChangePrintingDialogProps {
  cardLookup: Pick<CardLookupService, 'fetchPrintings'>;
}

type Load =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; printings: ScryfallCard[] };

function thumbnail(printing: ScryfallCard): string | undefined {
  const uris = printing.image_uris ?? printing.card_faces?.[0]?.image_uris;
  return uris?.normal ?? uris?.small;
}

function printingLabel(printing: ScryfallCard): string {
  const year = printing.released_at?.slice(0, 4);
  // Some printings exist only in another language (Klingon Star Trek cards,
  // Japanese promos); say so, or they look like duplicates of an English one.
  const lang = printing.lang && printing.lang !== 'en' ? printing.lang.toUpperCase() : undefined;
  return [printing.set_name ?? printing.set?.toUpperCase(), printing.collector_number && `#${printing.collector_number}`, year, lang]
    .filter(Boolean)
    .join(' · ');
}

export function ChangePrintingDialog({ cardLookup }: ChangePrintingDialogProps) {
  const cardId = useChangePrintingStore((s) => s.cardId);
  const close = useChangePrintingStore((s) => s.close);
  const yDoc = useGameInstance((s) => s.yDoc);

  const [card, setCard] = useState<WhiteboardCard | null>(null);
  const [load, setLoad] = useState<Load>({ state: 'loading' });

  // Follow the card in Yjs while the picker is open.
  useEffect(() => {
    if (!cardId || !yDoc) {
      setCard(null);
      return;
    }
    const yCards = yDoc.getMap<WhiteboardCard>(YDOC_CARDS_ON_BOARD);
    const sync = () => {
      const current = yCards.get(cardId);
      if (canChangePrinting(current)) setCard(current);
      else close();
    };
    sync();
    yCards.observe(sync);
    return () => yCards.unobserve(sync);
  }, [cardId, yDoc, close]);

  // Fetch the printings once per card name; a response for a card the picker
  // has since moved on from is dropped.
  const name = card?.name;
  useEffect(() => {
    if (!name) return;
    let current = true;
    setLoad({ state: 'loading' });
    cardLookup
      .fetchPrintings(name)
      .then((printings) => current && setLoad({ state: 'ready', printings }))
      .catch(() => current && setLoad({ state: 'error', message: 'Could not load printings from Scryfall. Try again in a moment.' }));
    return () => {
      current = false;
    };
  }, [name, cardLookup]);

  const choose = (printing: ScryfallCard) => {
    if (cardId) changeCardPrinting(cardId, printing);
    close();
  };

  return (
    <Dialog open={!!cardId && !!card} onOpenChange={(open) => !open && close()}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Change printing</DialogTitle>
          <DialogDescription>{name}</DialogDescription>
        </DialogHeader>
        <div className="px-6 pb-6 max-h-[70vh] overflow-y-auto">
          {load.state === 'loading' && <p className="text-sm text-gray-400">Loading printings…</p>}
          {load.state === 'error' && (
            <Alert variant="destructive">
              <AlertDescription>{load.message}</AlertDescription>
            </Alert>
          )}
          {load.state === 'ready' && load.printings.length === 0 && (
            <p className="text-sm text-gray-400">Scryfall has no other printings of this card.</p>
          )}
          {load.state === 'ready' && load.printings.length > 0 && (
            <ul className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {load.printings.map((printing) => {
                const isCurrent = printing.id === card?.scryfallId;
                const label = printingLabel(printing);
                const image = thumbnail(printing);
                return (
                  <li key={printing.id}>
                    <button
                      type="button"
                      onClick={() => choose(printing)}
                      aria-label={label}
                      aria-current={isCurrent ? 'true' : undefined}
                      className={`w-full text-left rounded-lg p-1 transition-colors cursor-pointer hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-blue-500 ${
                        isCurrent ? 'ring-2 ring-blue-500' : ''
                      }`}
                    >
                      {image ? (
                        <img src={image} alt="" loading="lazy" className="w-full rounded-md aspect-[488/680] object-cover" />
                      ) : (
                        <div className="w-full rounded-md aspect-[488/680] bg-[#2a2a2a]" />
                      )}
                      <span className="block mt-1 text-xs text-gray-300 leading-snug">
                        {label}
                        {isCurrent && <span className="text-blue-400"> · current</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
