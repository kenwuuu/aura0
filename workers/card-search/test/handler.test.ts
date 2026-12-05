import { beforeEach, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from '../src/index';
import { keyShard, normalizeKey, rowShard } from '../src/shard';

const CARDS = [
  { id: 'id-solring', name: 'Sol Ring', set: 'ltc', collector_number: '284', type_line: 'Artifact' },
  { id: 'id-spdr', name: 'SP//dr, Piloted by Peni', set: 'spm', collector_number: '1', type_line: 'Legendary Artifact' },
];

/** A shard tree shaped like build/build_shards.py's output, served as ASSETS. */
function fakeEnv(updatedAt = new Date().toISOString()): Env {
  const files = new Map<string, unknown>();
  const put = (path: string, key: string, value: unknown) => {
    const obj = (files.get(path) as Record<string, unknown>) ?? {};
    obj[key] = value;
    files.set(path, obj);
  };
  for (const c of CARDS) {
    for (const key of [normalizeKey(c.name), normalizeKey(`${c.set}${c.collector_number}`)]) {
      put(`/k/${keyShard(key)}.json`, key, c.id);
    }
    put(`/r/${rowShard(c.id)}.json`, c.id, c);
  }
  files.set('/meta.json', {
    dataset: 'default_cards', entries: 4, cards: 2, source_updated_at: updatedAt,
    built_at: updatedAt, key_shards: 2048, row_shards: 8192,
  });
  return {
    ASSETS: {
      fetch: async (req: Request) => {
        const path = new URL(req.url).pathname;
        // The builder writes every shard, empty ones included.
        const body = files.get(path) ?? (/^\/[kr]\/\d+\.json$/.test(path) ? {} : undefined);
        return body === undefined ? new Response('{}', { status: 404 }) : Response.json(body);
      },
    },
  };
}

const call = (path: string, init?: RequestInit, env = fakeEnv()) =>
  worker.fetch(new Request(`https://digitalocean-ws-ipv4.aura0.app${path}`, init), env);

describe('aura0-cards', () => {
  let env: Env;
  beforeEach(() => { env = fakeEnv(); });

  it('looks a card up by name, case- and space-insensitively, with CORS', async () => {
    const res = await call(`/v1/cards/${encodeURIComponent('sol  RING')}`, undefined, env);
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(await res.json()).toMatchObject({ id: 'id-solring', name: 'Sol Ring' });
  });

  it('looks a card up by set + collector number', async () => {
    const res = await call('/v1/cards/ltc284', undefined, env);
    expect(((await res.json()) as { id: string }).id).toBe('id-solring');
  });

  it('keeps an encoded slash inside the name (the droplet 404ed these)', async () => {
    const res = await call(`/v1/cards/${encodeURIComponent('SP//dr, Piloted by Peni')}`, undefined, env);
    expect(res.status).toBe(200);
  });

  it('404s an unknown card with the droplet\'s body', async () => {
    const res = await call('/v1/cards/Not%20A%20Card', undefined, env);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ detail: 'Card not found' });
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('rejects an unknown dataset like the droplet', async () => {
    const res = await call('/v1/cards/Sol%20Ring?dataset=oracle_cards', undefined, env);
    expect(res.status).toBe(400);
  });

  it('answers a CORS preflight, echoing the requested headers', async () => {
    const res = await call('/v1/cards/Sol%20Ring', {
      method: 'OPTIONS',
      headers: { 'Access-Control-Request-Headers': 'sentry-trace,baggage' },
    }, env);
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-headers')).toBe('sentry-trace,baggage');
  });

  it('bulk-looks-up and reports misses', async () => {
    const res = await call('/v1/cards/bulk/lookup', {
      method: 'POST', body: JSON.stringify({ card_ids: ['Sol Ring', 'Nope'] }),
    }, env);
    expect(await res.json()).toMatchObject({ results: [{ id: 'id-solring' }], not_found: ['Nope'] });
  });

  it('reports health, and degrades once the data is stale', async () => {
    const fresh = await (await call('/v1/health', undefined, env)).json() as { status: string };
    expect(fresh.status).toBe('ok');
    const old = new Date(Date.now() - 11 * 24 * 3600 * 1000).toISOString();
    // meta.json is cached per isolate; a fresh module import is a fresh isolate.
    vi.resetModules();
    const { default: fresh_worker } = await import('../src/index');
    const res = await fresh_worker.fetch(new Request('https://x/v1/health'), fakeEnv(old));
    expect(await res.json()).toMatchObject({ status: 'degraded', datasets: { default_cards: { stale: true } } });
  });
});
