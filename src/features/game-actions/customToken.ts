import type { Card } from '@/features/player';
import { makeCardId } from '@/shared/utils/ids';

const escapeXml = (text: string) => text.replace(/[<>&"']/g, (char) =>
  ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[char]!);

/** A shared, self-contained face: custom tokens never need a card API or image host. */
export function createCustomTokenCard(name: string): Card {
  const title = name.trim().slice(0, 60);
  if (!title) throw new Error('Enter a token name');
  const lines = title.match(/.{1,20}/g) ?? [];
  const text = lines.map((line, i) => `<text x="150" y="${170 + i * 36}" text-anchor="middle" font-size="25" fill="white">${escapeXml(line)}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="420" viewBox="0 0 300 420"><rect width="300" height="420" rx="20" fill="#151820"/><rect x="12" y="12" width="276" height="396" rx="14" fill="#343d50" stroke="#cbd5e1" stroke-width="3"/><text x="150" y="65" text-anchor="middle" font-size="20" fill="#cbd5e1">TOKEN</text>${text}</svg>`;
  const image = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  return {
    id: makeCardId(), cardNumber: -1, name: title, type_line: 'Token',
    images: { front: { normal: image, large: image, small: image, png: image } },
    x: 0, y: 0, rotation: 0, isTapped: false, isFlipped: false, counters: [],
  };
}
