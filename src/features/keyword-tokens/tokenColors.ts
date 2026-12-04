import { useGameInstance } from '@/app/stores/gameInstanceStore';
import { YDOC_KEYWORD_TOKENS } from '@/constants';
import type { KeywordToken } from './types';

// Light backgrounds keep the existing black counter symbols readable.
export const TOKEN_COLORS = [
  { name: 'Gold', value: '#f8e7b9' },
  { name: 'Blue', value: '#93c5fd' },
  { name: 'Green', value: '#86efac' },
  { name: 'Red', value: '#fca5a5' },
  { name: 'Purple', value: '#d8b4fe' },
  { name: 'Orange', value: '#fdba74' },
  { name: 'Gray', value: '#d1d5db' },
] as const;

export function setTokenColor(id: string, color: string): void {
  const { yDoc, playerId } = useGameInstance.getState();
  if (!yDoc || !playerId || !TOKEN_COLORS.some((choice) => choice.value === color)) return;
  const tokens = yDoc.getMap<KeywordToken>(YDOC_KEYWORD_TOKENS);
  const token = tokens.get(id);
  if (!token || token.ownerId !== playerId) return;
  tokens.set(id, { ...token, backgroundColor: color });
}
