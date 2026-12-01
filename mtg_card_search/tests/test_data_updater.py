import dataclasses
import gzip
import json
import subprocess
import sys
import textwrap
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest

import data_updater
from data_updater import DataSanityError


def test_acquire_lock_blocks_concurrent_run(tmp_path, monkeypatch):
    lock_path = tmp_path / ".data_updater.lock"
    monkeypatch.setattr(data_updater, "LOCK_PATH", lock_path)

    holder_script = textwrap.dedent(f"""
        import fcntl, time
        f = open({str(lock_path)!r}, "w")
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        print("locked", flush=True)
        time.sleep(2)
    """)
    proc = subprocess.Popen(
        [sys.executable, "-c", holder_script],
        stdout=subprocess.PIPE,
        text=True,
    )
    assert proc.stdout.readline().strip() == "locked"

    blocked = data_updater.acquire_lock()
    assert blocked is None

    proc.wait(timeout=5)

    free = data_updater.acquire_lock()
    assert free is not None
    free.close()


def _write_fixture(folder: Path, name: str, count: int) -> None:
    # Scryfall's bulk format: gzipped JSON Lines, one card per line.
    lines = "".join(json.dumps({"name": f"Card {i}"}) + "\n" for i in range(count))
    with gzip.open(folder / f"{name}.jsonl.gz", "wt") as f:
        f.write(lines)


def _isolate(tmp_path, monkeypatch, dataset_name="fakeset"):
    monkeypatch.setattr(data_updater, "FOLDER", str(tmp_path))
    monkeypatch.setattr(data_updater, "BULK_DATA_TYPES", [dataset_name])
    monkeypatch.setattr(data_updater, "COUNTS_PATH", tmp_path / ".dataset_counts.json")
    return dataset_name


def test_convert_jsonl_to_ndjson_rejects_sharp_drop(tmp_path, monkeypatch):
    dataset_name = _isolate(tmp_path, monkeypatch)

    _write_fixture(tmp_path, dataset_name, 10)
    baseline_counts = data_updater.convert_jsonl_to_ndjson()
    assert baseline_counts[dataset_name] == 10
    ndjson_before = (tmp_path / f"{dataset_name}.ndjson").read_text()
    counts_before = json.loads((tmp_path / ".dataset_counts.json").read_text())

    _write_fixture(tmp_path, dataset_name, 1)
    try:
        data_updater.convert_jsonl_to_ndjson()
        assert False, "expected DataSanityError"
    except DataSanityError:
        pass

    assert (tmp_path / f"{dataset_name}.ndjson").read_text() == ndjson_before
    assert json.loads((tmp_path / ".dataset_counts.json").read_text()) == counts_before
    assert not (tmp_path / f"{dataset_name}.ndjson_new").exists()
    # A rejected download is NOT deleted — we didn't promote it, so keep it for
    # debugging rather than silently discarding it.
    assert (tmp_path / f"{dataset_name}.jsonl.gz").exists()


def test_convert_jsonl_to_ndjson_accepts_growth(tmp_path, monkeypatch):
    dataset_name = _isolate(tmp_path, monkeypatch)

    _write_fixture(tmp_path, dataset_name, 10)
    first_counts = data_updater.convert_jsonl_to_ndjson()
    assert first_counts[dataset_name] == 10

    _write_fixture(tmp_path, dataset_name, 12)
    second_counts = data_updater.convert_jsonl_to_ndjson()
    assert second_counts[dataset_name] == 12
    assert json.loads((tmp_path / ".dataset_counts.json").read_text())[dataset_name] == 12
    assert len((tmp_path / f"{dataset_name}.ndjson").read_text().splitlines()) == 12


def test_convert_removes_raw_json_after_success(tmp_path, monkeypatch):
    # The raw .json is only needed for the conversion; leaving it around is what
    # filled the prod disk. A successful convert must delete it.
    dataset_name = _isolate(tmp_path, monkeypatch)

    _write_fixture(tmp_path, dataset_name, 10)
    assert (tmp_path / f"{dataset_name}.jsonl.gz").exists()

    data_updater.convert_jsonl_to_ndjson()

    assert (tmp_path / f"{dataset_name}.ndjson").exists()
    assert not (tmp_path / f"{dataset_name}.jsonl.gz").exists()


def test_convert_preserves_each_card_line(tmp_path, monkeypatch):
    dataset_name = _isolate(tmp_path, monkeypatch)
    _write_fixture(tmp_path, dataset_name, 3)

    data_updater.convert_jsonl_to_ndjson()

    rows = [json.loads(l) for l in (tmp_path / f"{dataset_name}.ndjson").read_text().splitlines()]
    assert rows == [{"name": "Card 0"}, {"name": "Card 1"}, {"name": "Card 2"}]


def test_convert_rejects_corrupt_line_without_replacing(tmp_path, monkeypatch):
    dataset_name = _isolate(tmp_path, monkeypatch)
    _write_fixture(tmp_path, dataset_name, 3)
    data_updater.convert_jsonl_to_ndjson()
    ndjson_before = (tmp_path / f"{dataset_name}.ndjson").read_text()

    with gzip.open(tmp_path / f"{dataset_name}.jsonl.gz", "wt") as f:
        f.write('{"name": "Card 0"}\n{"name": "Card 1", "trunc')

    with pytest.raises(json.JSONDecodeError):
        data_updater.convert_jsonl_to_ndjson()
    assert (tmp_path / f"{dataset_name}.ndjson").read_text() == ndjson_before


def _bulk_listing(**entry):
    return {"data": [{"type": "oracle_cards", "jsonl_download_uri": "https://x/oracle.jsonl.gz"},
                     {"type": "default_cards", **entry}]}


def test_bulk_download_url_reads_jsonl_uri():
    # Shape of Scryfall's live /bulk-data entry as of 2026-12: no `download_uri`.
    listing = _bulk_listing(jsonl_download_uri="https://x/default.jsonl.gz")
    assert data_updater.get_bulk_download_url(listing, "default_cards") == "https://x/default.jsonl.gz"


def test_bulk_download_url_explains_missing_jsonl_uri():
    listing = _bulk_listing(download_uri="https://x/default.json")
    with pytest.raises(ValueError, match="jsonl_download_uri"):
        data_updater.get_bulk_download_url(listing, "default_cards")


def test_bulk_download_url_unknown_type():
    with pytest.raises(ValueError, match="No bulk data type"):
        data_updater.get_bulk_download_url(_bulk_listing(jsonl_download_uri="u"), "nope")


def test_relative_card_dir_resolves_against_service_root_not_cwd(tmp_path, monkeypatch):
    import settings as settings_module
    monkeypatch.chdir(tmp_path)  # cron starts in $HOME, not the service root
    resolved = settings_module._resolve_service_path("./cards")
    assert resolved == settings_module.SERVICE_ROOT / "cards"
    assert settings_module._resolve_service_path(str(tmp_path)) == tmp_path


def _patched_settings(monkeypatch, **overrides):
    new_settings = dataclasses.replace(data_updater.settings, **overrides)
    monkeypatch.setattr(data_updater, "settings", new_settings)
    return new_settings


def test_ping_healthcheck_sequence(monkeypatch):
    _patched_settings(monkeypatch, healthcheck_ping_url="https://hc-ping.com/abc123")

    calls = []
    monkeypatch.setattr(
        data_updater.requests, "get",
        lambda url, timeout=None: calls.append(url) or None,
    )

    data_updater.ping_healthcheck("/start")
    data_updater.ping_healthcheck()
    data_updater.ping_healthcheck("/fail")

    assert calls == [
        "https://hc-ping.com/abc123/start",
        "https://hc-ping.com/abc123",
        "https://hc-ping.com/abc123/fail",
    ]


def test_ping_healthcheck_noop_without_url(monkeypatch):
    _patched_settings(monkeypatch, healthcheck_ping_url=None)

    calls = []
    monkeypatch.setattr(
        data_updater.requests, "get",
        lambda url, timeout=None: calls.append(url) or None,
    )

    data_updater.ping_healthcheck()
    assert calls == []


def test_init_posthog_noop_without_key(monkeypatch):
    _patched_settings(monkeypatch, posthog_api_key=None)
    assert data_updater.init_posthog() is False


def test_notify_posthog_noop_when_disabled(monkeypatch):
    calls = []
    monkeypatch.setattr(data_updater.posthog, "capture", lambda **kw: calls.append(kw))

    data_updater.notify_posthog(False, "data_update_succeeded", {"counts": {}})
    assert calls == []


def test_init_sentry_noop_without_dsn(monkeypatch):
    _patched_settings(monkeypatch, sentry_dsn=None)
    assert data_updater.init_sentry() is None
