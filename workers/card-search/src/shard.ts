/**
 * Shard addressing shared by the Worker and (in Python) build/build_shards.py.
 * Both sides MUST agree byte-for-byte: a key normalised or hashed differently
 * here than at build time silently 404s. `test/hash-vectors.json` is written by
 * the Python builder's tests and asserted here, so a drift fails CI on both.
 */

/** Number of key-index shards: `k/<n>.json` maps normalized key -> card id. */
export const KEY_SHARDS = 2048;
/** Number of card shards: `r/<n>.json` maps card id -> trimmed card. */
export const ROW_SHARDS = 8192;

/**
 * Mirror of `card_index.normalize_key`: `raw.strip().lower().replace(" ", "")`.
 * Python's `str.strip()` with no argument strips Unicode whitespace, as does
 * `String.prototype.trim()`; only the ASCII space is removed from the interior.
 */
export function normalizeKey(raw: string): string {
  return raw.trim().toLowerCase().replaceAll(' ', '');
}

const encoder = new TextEncoder();

/** 32-bit FNV-1a over the UTF-8 bytes of `s`. */
export function fnv1a32(s: string): number {
  let h = 0x811c9dc5;
  for (const byte of encoder.encode(s)) {
    h ^= byte;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export const keyShard = (normalizedKey: string): number => fnv1a32(normalizedKey) % KEY_SHARDS;
export const rowShard = (cardId: string): number => fnv1a32(cardId) % ROW_SHARDS;
