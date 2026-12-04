import { useState } from 'react';
import { useGameInstance } from '@/app/stores/gameInstanceStore';
import { YDOC_KEYWORD_TOKENS } from '@/constants';
import {
  DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem,
} from '@/shared/ui/dropdown-menu';
import type { KeywordToken } from './types';
import { setTokenColor, TOKEN_COLORS } from './tokenColors';

export function TokenColorMenu({ tokenId }: { tokenId: string }) {
  const [expanded, setExpanded] = useState(false);
  const { yDoc, playerId } = useGameInstance.getState();
  const token = yDoc?.getMap<KeywordToken>(YDOC_KEYWORD_TOKENS).get(tokenId);
  if (!token || token.ownerId !== playerId) return null;
  return (
    <>
      <DropdownMenuItem
        aria-expanded={expanded}
        onSelect={(event) => {
          event.preventDefault();
          setExpanded((open) => !open);
        }}
      >
        Counter color
      </DropdownMenuItem>
      {expanded && (
        <DropdownMenuRadioGroup value={token.backgroundColor} onValueChange={(color) => setTokenColor(tokenId, color)}>
          {TOKEN_COLORS.map(({ name, value }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              <span aria-hidden="true" className="mr-2 h-3 w-3 rounded-full" style={{ backgroundColor: value }} />
              {name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      )}
    </>
  );
}
