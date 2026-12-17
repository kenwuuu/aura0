import { describe, expect, it } from 'vitest';
import vectors from './hash-vectors.json';
import { fnv1a32, keyShard, normalizeKey, rowShard } from '../src/shard';

// Written by build/test_build_shards.py from the Python builder. If the two
// sides ever hash or normalise differently, lookups silently 404 — this is the
// tripwire.
describe('shard addressing matches the Python builder', () => {
  for (const v of vectors as Array<Record<string, unknown>>) {
    if ('fnv' in v) {
      it(`hashes ${JSON.stringify(v.s)}`, () => {
        const s = v.s as string;
        expect(fnv1a32(s)).toBe(v.fnv);
        expect(keyShard(s)).toBe(v.key_shard);
        expect(rowShard(s)).toBe(v.row_shard);
      });
    } else {
      it(`normalises ${JSON.stringify(v.normalize)}`, () => {
        expect(normalizeKey(v.normalize as string)).toBe(v.expected);
      });
    }
  }
});
