/**
 * aura0-cards — the card lookup API, served from Cloudflare instead of the
 * droplet's FastAPI service (mtg_card_search/api.py).
 *
 * Same contract, same URLs: it is routed onto
 * `digitalocean-ws-ipv4.aura0.app/v1/*`, so the client did not change. The data
 * is static assets built weekly by .github/workflows/card-data-refresh.yml from
 * Scryfall's bulk file (see build/build_shards.py); a lookup is two asset reads:
 *
 *   normalize(name) -> k/<fnv(key) % KEY_SHARDS>.json   { key: card id }
 *   card id         -> r/<fnv(id)  % ROW_SHARDS>.json   { id: card }
 *
 * Differences from the droplet, on purpose:
 *  - Cards are trimmed to the fields a client reads (no prices/legalities/URIs).
 *  - A name containing "/" works (SP//dr, Piloted by Peni): the droplet's router
 *    decoded `%2F` into a path separator before matching, so it 404ed.
 *  - Bulk lookup and random are capped lower (Workers Free CPU/subrequest
 *    limits). The app uses neither; they exist for parity.
 */
import { keyShard, normalizeKey, rowShard } from './shard';

/** The static-assets binding: only `fetch` is used. */
export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

type Card = Record<string, unknown>;
type Meta = {
  dataset: string;
  entries: number;
  cards: number;
  source_updated_at: string;
  built_at: string;
  row_shards: number;
  key_shards: number;
};

const DATASET = 'default_cards';
const BULK_MAX_IDS = 50;
const RANDOM_MAX_N = 25;
const STALE_AFTER_SECONDS = 10 * 24 * 3600;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

// Parsed shards, per isolate. Key shards are small (~3 KB) and there are only
// KEY_SHARDS of them, so all may stay; card shards are bounded.
const keyCache = new Map<number, Record<string, string>>();
const rowCache = new Map<number, Record<string, Card>>();
const ROW_CACHE_MAX = 512;
let metaCache: { meta: Meta; at: number } | null = null;

async function readAsset<T>(env: Env, path: string): Promise<T> {
  const res = await env.ASSETS.fetch(new Request(`https://assets.local/${path}`));
  if (!res.ok) throw new Error(`asset ${path}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

async function keyIndex(env: Env, shard: number) {
  let idx = keyCache.get(shard);
  if (!idx) {
    idx = await readAsset<Record<string, string>>(env, `k/${shard}.json`);
    keyCache.set(shard, idx);
  }
  return idx;
}

async function rowIndex(env: Env, shard: number) {
  let rows = rowCache.get(shard);
  if (!rows) {
    rows = await readAsset<Record<string, Card>>(env, `r/${shard}.json`);
    if (rowCache.size >= ROW_CACHE_MAX) rowCache.delete(rowCache.keys().next().value!);
    rowCache.set(shard, rows);
  }
  return rows;
}

async function getMeta(env: Env): Promise<Meta> {
  // A deploy replaces the isolate, so a short cache cannot outlive the data.
  if (!metaCache || Date.now() - metaCache.at > 60_000) {
    metaCache = { meta: await readAsset<Meta>(env, 'meta.json'), at: Date.now() };
  }
  return metaCache.meta;
}

export async function lookupCard(env: Env, cardId: string): Promise<Card | null> {
  const key = normalizeKey(cardId);
  if (!key) return null;
  const id = (await keyIndex(env, keyShard(key)))[key];
  if (!id) return null;
  return (await rowIndex(env, rowShard(id)))[id] ?? null;
}

function json(body: unknown, status = 200, cacheSeconds = 0): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': cacheSeconds > 0 ? `public, max-age=${cacheSeconds}` : 'no-store',
      ...CORS_HEADERS,
    },
  });
}

function badDataset(dataset: string | null): Response | null {
  if (dataset === null || dataset === DATASET) return null;
  return json({ detail: `Unknown dataset: '${dataset}'. Valid options: ['${DATASET}']` }, 400);
}

async function health(env: Env): Promise<Response> {
  const meta = await getMeta(env);
  const ageSeconds = (Date.now() - Date.parse(meta.source_updated_at)) / 1000;
  const stale = ageSeconds > STALE_AFTER_SECONDS;
  return json({
    status: stale ? 'degraded' : 'ok',
    source: 'cloudflare-worker',
    datasets: {
      [DATASET]: {
        entries: meta.entries,
        cards: meta.cards,
        last_updated: meta.source_updated_at,
        built_at: meta.built_at,
        age_seconds: ageSeconds,
        stale,
      },
    },
  });
}

async function randomCards(env: Env, url: URL): Promise<Response> {
  const n = Number(url.searchParams.get('n'));
  if (!Number.isInteger(n) || n < 1 || n > RANDOM_MAX_N) {
    return json({ detail: `n must be an integer between 1 and ${RANDOM_MAX_N}` }, 422);
  }
  const meta = await getMeta(env);
  const results: Card[] = [];
  const seen = new Set<string>();
  // Sample shards, then a card within each. Weighted per shard rather than per
  // card, which at ~14 cards a shard is close enough for a "random cards" toy.
  for (let tries = 0; results.length < n && tries < n * 4; tries++) {
    const rows = await rowIndex(env, Math.floor(Math.random() * meta.row_shards));
    const ids = Object.keys(rows);
    const id = ids[Math.floor(Math.random() * ids.length)];
    if (id && !seen.has(id)) {
      seen.add(id);
      results.push(rows[id]);
    }
  }
  return json({ results });
}

async function bulkLookup(env: Env, request: Request): Promise<Response> {
  let body: { card_ids?: unknown; dataset?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ detail: 'Body must be JSON: {"card_ids": [...]}' }, 422);
  }
  const ids = body.card_ids;
  if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string')) {
    return json({ detail: 'card_ids must be a list of strings' }, 422);
  }
  if (ids.length > BULK_MAX_IDS) {
    return json({ detail: `At most ${BULK_MAX_IDS} card_ids per request` }, 422);
  }
  const bad = badDataset(typeof body.dataset === 'string' ? body.dataset : null);
  if (bad) return bad;
  const results: Card[] = [];
  const notFound: string[] = [];
  for (const id of ids as string[]) {
    const card = await lookupCard(env, id);
    if (card) results.push(card);
    else notFound.push(id);
  }
  return json({ results, not_found: notFound });
}

export async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...CORS_HEADERS,
        // The app sends Sentry's trace headers to this host, so echo whatever
        // the preflight asks for rather than enumerating them.
        'Access-Control-Allow-Headers': request.headers.get('Access-Control-Request-Headers') ?? '*',
      },
    });
  }

  if (path === '/v1/health' && request.method === 'GET') return health(env);

  if (path === '/v1/cards/bulk/lookup') {
    return request.method === 'POST' ? bulkLookup(env, request) : json({ detail: 'Method Not Allowed' }, 405);
  }

  if (path.startsWith('/v1/cards/')) {
    if (request.method !== 'GET') return json({ detail: 'Method Not Allowed' }, 405);
    const bad = badDataset(url.searchParams.get('dataset'));
    if (bad) return bad;
    if (path === '/v1/cards/random') return randomCards(env, url);

    let cardId: string;
    try {
      // Decode the raw path ourselves so an encoded "/" stays part of the name.
      cardId = decodeURIComponent(path.slice('/v1/cards/'.length));
    } catch {
      return json({ detail: 'Card not found' }, 404, 300);
    }
    const card = await lookupCard(env, cardId);
    return card ? json(card, 200, 3600) : json({ detail: 'Card not found' }, 404, 300);
  }

  return json({ detail: 'Not Found' }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await handle(request, env);
    } catch (err) {
      console.error('card lookup failed', err);
      return json({ detail: 'Internal error' }, 500);
    }
  },
};
