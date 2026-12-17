"""Parity: the Worker's shards must answer exactly what the droplet's index does.

Run: python -m pytest workers/card-search/build  (needs marisa-trie, as the API does)
"""
import gzip
import json
import shutil
from pathlib import Path

import pytest

import build_shards as bs
import card_index

FIXTURE = bs.REPO_ROOT / "mtg_card_search" / "tests" / "fixtures" / "sample_cards.ndjson"
VECTORS = Path(__file__).resolve().parents[1] / "test" / "hash-vectors.json"


def _resolve(out: Path, raw_key: str):
    key = card_index.normalize_key(raw_key)
    keys = json.loads((out / "k" / f"{bs.key_shard(key)}.json").read_text())
    card_id = keys.get(key)
    if card_id is None:
        return None
    return json.loads((out / "r" / f"{bs.row_shard(card_id)}.json").read_text())[card_id]


@pytest.fixture(scope="module")
def built(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("parity")
    shutil.copy(FIXTURE, tmp / "default_cards.ndjson")
    card_index.build_artifacts(tmp, "default_cards")
    meta = bs.build(bs.iter_cards(FIXTURE), tmp / "out", "2026-12-01T00:00:00+00:00")
    return tmp, meta


def _droplet_index(tmp: Path) -> dict:
    """key -> card id, as the droplet's marisa index resolves it."""
    import marisa_trie
    trie = marisa_trie.RecordTrie(card_index.TRIE_FMT).load(str(tmp / "default_cards.marisa"))
    raw = (tmp / "default_cards.ndjson").read_bytes()
    out = {}
    for key, (offset,) in trie.items():
        line = raw[offset:raw.index(b"\n", offset)]
        out[key] = json.loads(line)["id"]
    return out


def test_every_droplet_key_resolves_to_the_same_card(built):
    tmp, meta = built
    expected = _droplet_index(tmp)
    assert len(expected) == meta["entries"] > 100
    mismatches = {k: (v, (_resolve(tmp / "out", k) or {}).get("id")) for k, v in expected.items()
                  if (_resolve(tmp / "out", k) or {}).get("id") != v}
    assert mismatches == {}


def test_no_extra_keys(built):
    tmp, _ = built
    expected = _droplet_index(tmp)
    shard_keys = {}
    for f in (tmp / "out" / "k").iterdir():
        shard_keys.update(json.loads(f.read_text()))
    assert set(shard_keys) == set(expected)


def test_unknown_name_misses(built):
    tmp, _ = built
    assert _resolve(tmp / "out", "Definitely Not A Card Name") is None


def test_trimmed_card_keeps_every_field_the_client_reads(built):
    # src/infrastructure/cards/types.ts ScryfallCard
    tmp, _ = built
    source = {c["id"]: c for c in bs.iter_cards(FIXTURE)}
    for f in (tmp / "out" / "r").iterdir():
        for card_id, card in json.loads(f.read_text()).items():
            src = source[card_id]
            for field in ("id", "name", "type_line", "oracle_text", "image_uris"):
                assert card.get(field) == src.get(field), (card_id, field)
            for face, src_face in zip(card.get("card_faces", []), src.get("card_faces", [])):
                assert face.get("image_uris") == src_face.get("image_uris")
            for part, src_part in zip(card.get("all_parts", []), src.get("all_parts", [])):
                for field in ("id", "component", "name", "type_line", "uri"):
                    assert part.get(field) == src_part.get(field)
            assert "prices" not in card


def test_reads_gzipped_jsonl(tmp_path):
    gz = tmp_path / "x.jsonl.gz"
    with gzip.open(gz, "wb") as f:
        f.write(FIXTURE.read_bytes())
    assert len(list(bs.iter_cards(gz))) == len(list(bs.iter_cards(FIXTURE)))


def test_build_is_deterministic(tmp_path):
    a = bs.build(bs.iter_cards(FIXTURE), tmp_path / "a", "t")
    b = bs.build(bs.iter_cards(FIXTURE), tmp_path / "b", "t")
    assert a["entries"] == b["entries"]
    for sub in ("k", "r"):
        for f in (tmp_path / "a" / sub).iterdir():
            assert f.read_bytes() == (tmp_path / "b" / sub / f.name).read_bytes()


def test_hash_vectors_match_committed_file():
    """The same vectors are asserted by test/shard.test.ts against the TS port."""
    samples = ["solring", "commanderspock", "sp//dr,pilotedbypeni", "ltc284", "jötunngrunt",
               "lim-dûl'svault", "ætherize", "", "a", "brazenborrower//pettytheft"]
    vectors = [{"s": s, "fnv": bs.fnv1a32(s), "key_shard": bs.key_shard(s), "row_shard": bs.row_shard(s)}
               for s in samples]
    vectors += [{"normalize": raw, "expected": card_index.normalize_key(raw)}
                for raw in ["  Sol Ring ", "SP//dr, Piloted by Peni", "Jötunn Grunt", "\tÆtherize\n"]]
    if not VECTORS.exists():
        VECTORS.parent.mkdir(parents=True, exist_ok=True)
        VECTORS.write_text(json.dumps(vectors, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    assert json.loads(VECTORS.read_text(encoding="utf-8")) == vectors
