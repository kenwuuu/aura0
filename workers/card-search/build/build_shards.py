"""Build the aura0-cards Worker's static data from a Scryfall bulk file.

    python build_shards.py --download --out ../data            # what CI runs
    python build_shards.py --input cards.jsonl.gz --out ../data

Output (served as Worker static assets, read by src/index.ts):

    k/<n>.json   { normalized key: card id }   n = fnv1a32(key) % KEY_SHARDS
    r/<n>.json   { card id: trimmed card }     n = fnv1a32(id)  % ROW_SHARDS
    meta.json    counts + Scryfall's updated_at (drives /v1/health staleness)

Which keys exist, which rows are skipped and which row wins a contested key are
NOT decided here: they come from `mtg_card_search/card_index.py`, the module the
droplet's API indexes with. Importing it (instead of re-implementing it) is what
keeps the Worker answering exactly what the droplet answered.

Shards are addressed by a hash of the key / card id, never by row position, so a
new set only touches the shards its own cards hash into, and the weekly deploy
uploads a small diff rather than the whole data set.
"""
from __future__ import annotations

import argparse
import gzip
import json
import shutil
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import IO, Iterator

REPO_ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(REPO_ROOT / "mtg_card_search"))
import card_index  # noqa: E402  (path set up above)

KEY_SHARDS = 2048
ROW_SHARDS = 8192
DATASET = "default_cards"
# Scryfall asks API clients to identify themselves; a project URL, not a person.
USER_AGENT = "Aura0CardIndex/1.0 (+https://aura0.app)"
# Refuse to publish a data set that shrank sharply against what is live: card
# counts only grow, so a big drop means a truncated or broken download.
MIN_COUNT_RATIO = 0.9

# Everything a client reads, and the fields a person debugging a lookup would
# want. Prices, purchase/related URIs, legalities and the like change daily and
# would make every shard differ every week, so they stay out.
CARD_FIELDS = (
    "object", "id", "oracle_id", "name", "lang", "layout", "set", "set_name",
    "collector_number", "released_at", "rarity", "type_line", "mana_cost", "cmc",
    "oracle_text", "power", "toughness", "loyalty", "defense", "colors",
    "color_identity", "keywords", "produced_mana", "flavor_name", "printed_name",
    "printed_type_line", "printed_text", "image_uris", "card_faces", "all_parts",
)
FACE_FIELDS = (
    "object", "name", "mana_cost", "type_line", "oracle_text", "power", "toughness",
    "loyalty", "defense", "colors", "flavor_name", "printed_name", "image_uris",
)
PART_FIELDS = ("object", "id", "component", "name", "type_line", "uri")


def fnv1a32(s: str) -> int:
    h = 0x811C9DC5
    for byte in s.encode("utf-8"):
        h ^= byte
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


def key_shard(key: str) -> int:
    return fnv1a32(key) % KEY_SHARDS


def row_shard(card_id: str) -> int:
    return fnv1a32(card_id) % ROW_SHARDS


def _pick(obj: dict, fields) -> dict:
    return {f: obj[f] for f in fields if f in obj}


def trim_card(card: dict) -> dict:
    out = _pick(card, CARD_FIELDS)
    if "card_faces" in out:
        out["card_faces"] = [_pick(face, FACE_FIELDS) for face in out["card_faces"]]
    if "all_parts" in out:
        out["all_parts"] = [_pick(part, PART_FIELDS) for part in out["all_parts"]]
    return out


def _open_rows(path: Path) -> IO[bytes]:
    return gzip.open(path, "rb") if path.suffix == ".gz" else path.open("rb")


def iter_cards(path: Path) -> Iterator[dict]:
    with _open_rows(path) as f:
        for line in f:
            line = line.strip()
            if line:
                yield json.loads(line)


def build(rows: Iterator[dict], out_dir: Path, source_updated_at: str) -> dict:
    """Write the shard tree into *out_dir* (replacing it) and return the meta."""
    # Which printing a key resolves to is card_index's decision (KeyAssigner),
    # the same one the droplet's index makes.
    assigner = card_index.KeyAssigner()
    trimmed: dict[str, dict] = {}
    for card in rows:
        if card_index.default_should_skip(card):
            continue
        card_id = card["id"]
        trimmed[card_id] = trim_card(card)
        assigner.add(card_id, card, card_index.default_key_extractor(card))
    key_to_id: dict[str, str] = assigner.finish()
    # Only cards some key resolves to are served.
    cards = {card_id: trimmed[card_id] for card_id in set(key_to_id.values())}
    del trimmed

    key_buckets: list[dict[str, str]] = [{} for _ in range(KEY_SHARDS)]
    for key, card_id in key_to_id.items():
        key_buckets[key_shard(key)][key] = card_id
    row_buckets: list[dict[str, dict]] = [{} for _ in range(ROW_SHARDS)]
    for card_id, card in cards.items():
        row_buckets[row_shard(card_id)][card_id] = card

    tmp = out_dir.with_name(out_dir.name + ".tmp")
    shutil.rmtree(tmp, ignore_errors=True)
    (tmp / "k").mkdir(parents=True)
    (tmp / "r").mkdir()
    # sort_keys + compact separators: identical input yields identical bytes, so
    # an unchanged shard is skipped by the asset upload.
    dump = lambda obj: json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    for n, bucket in enumerate(key_buckets):
        (tmp / "k" / f"{n}.json").write_text(dump(bucket), encoding="utf-8")
    for n, bucket in enumerate(row_buckets):
        (tmp / "r" / f"{n}.json").write_text(dump(bucket), encoding="utf-8")

    meta = {
        "dataset": DATASET,
        "entries": len(key_to_id),
        "cards": len(cards),
        "source_updated_at": source_updated_at,
        "built_at": datetime.now(timezone.utc).isoformat(),
        "key_shards": KEY_SHARDS,
        "row_shards": ROW_SHARDS,
        "key_schema_version": card_index.KEY_SCHEMA_VERSION,
    }
    (tmp / "meta.json").write_text(json.dumps(meta, indent=1), encoding="utf-8")

    shutil.rmtree(out_dir, ignore_errors=True)
    tmp.rename(out_dir)
    return meta


def _get(url: str) -> urllib.request.Request:
    return urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})


def download(dest: Path) -> str:
    """Download Scryfall's default_cards JSONL to *dest*; return its updated_at."""
    with urllib.request.urlopen(_get("https://api.scryfall.com/bulk-data"), timeout=60) as r:
        listing = json.load(r)
    entry = next((e for e in listing["data"] if e["type"] == DATASET), None)
    if entry is None or not entry.get("jsonl_download_uri"):
        raise SystemExit(f"Scryfall /bulk-data has no {DATASET} jsonl_download_uri: {entry!r}")
    with urllib.request.urlopen(_get(entry["jsonl_download_uri"]), timeout=600) as r, dest.open("wb") as f:
        shutil.copyfileobj(r, f, length=4 * 1024 * 1024)
    return entry["updated_at"]


def live_count(health_url: str) -> tuple[str, int] | None:
    """(field, value) from a live /v1/health. The Worker reports `cards`; the
    droplet only `entries` (keys), so compare like with like."""
    try:
        with urllib.request.urlopen(_get(health_url), timeout=30) as r:
            ds = json.load(r)["datasets"][DATASET]
        field = "cards" if "cards" in ds else "entries"
        return field, int(ds[field])
    except Exception as exc:  # first deploy, or the live API is down: don't block on it
        print(f"warning: could not read live count from {health_url}: {exc}", file=sys.stderr)
        return None


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    src = p.add_mutually_exclusive_group(required=True)
    src.add_argument("--download", action="store_true", help="fetch Scryfall's current default_cards JSONL")
    src.add_argument("--input", type=Path, help="a local .jsonl.gz / .ndjson file")
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--source-updated-at", help="with --input: the data's updated_at (default: now)")
    p.add_argument("--compare-health", help="live /v1/health URL; refuse a >10%% drop in cards against it")
    args = p.parse_args(argv)

    if args.download:
        raw = args.out.with_name("default_cards.jsonl.gz")
        updated_at = download(raw)
    else:
        raw = args.input
        updated_at = args.source_updated_at or datetime.now(timezone.utc).isoformat()

    meta = build(iter_cards(raw), args.out, updated_at)
    if args.download:
        raw.unlink()
    print(json.dumps(meta))

    if args.compare_health:
        live = live_count(args.compare_health)
        if live:
            field, value = live
            if meta[field] < value * MIN_COUNT_RATIO:
                print(f"error: {meta[field]} {field} is >10% below the live {value}; not publishing",
                      file=sys.stderr)
                return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
