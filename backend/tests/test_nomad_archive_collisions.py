"""WO-FIX-03: independent NOMAD creations cannot overwrite one another.

All files are synthetic and live in tmp_path. API cases use the suite's isolated
PostgreSQL and mock NOMAD; never run the suite against a development database.
"""

import json
import uuid
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from threading import Barrier
from types import SimpleNamespace

import pytest
import yaml
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.api.routes import nomad as routes
from app.api.routes import zip_explorer
from app.core.config import settings
from app.models import NomadUploadLog
from app.services import nomad
from tests.api.routes.test_nomad_imported_prepare import _setup
from tests.test_nomad_archive_ownership import _make_user

BASE = f"{settings.API_V1_STR}/nomad"
ARCHIVE_NAME = "abcd1234_20261221_120000.zip"


class FrozenDateTime(datetime):
    @classmethod
    def now(cls, tz=None):
        value = cls(2026, 12, 21, 12, tzinfo=timezone.utc)
        return value if tz is not None else value.replace(tzinfo=None)


@pytest.fixture(autouse=True)
def archive_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    root = tmp_path / "uploads"
    monkeypatch.setattr(nomad, "TEMP_UPLOAD_DIR", root)
    monkeypatch.setattr(routes, "TEMP_UPLOAD_DIR", root)
    monkeypatch.setattr(zip_explorer, "TEMP_UPLOAD_DIR", root)
    monkeypatch.setattr(nomad, "STASH_DIR", tmp_path / "stash")
    monkeypatch.setattr(routes, "datetime", FrozenDateTime)
    monkeypatch.setattr(settings, "NOMAD_OAUTH_ENABLED", False)
    return root


def _contents(path: Path) -> dict[str, bytes]:
    with zipfile.ZipFile(path) as archive:
        assert archive.testzip() is None
        return {name: archive.read(name) for name in archive.namelist()}


def test_identical_requested_names_preserve_both_archives(tmp_path: Path) -> None:
    first = nomad.create_secure_zip(
        [("data.txt", b"first")], archive_name=ARCHIVE_NAME, target_dir=tmp_path
    )
    original = first.read_bytes()
    second = nomad.create_secure_zip(
        [("data.txt", b"second")], archive_name=ARCHIVE_NAME, target_dir=tmp_path
    )
    assert first != second
    assert first.read_bytes() == original
    assert _contents(first) == {"data.txt": b"first"}
    assert _contents(second) == {"data.txt": b"second"}
    assert all(p.parent == tmp_path and p.suffix == ".zip" for p in (first, second))
    assert all(p.name.startswith(Path(ARCHIVE_NAME).stem) for p in (first, second))


def test_concurrent_identical_names_keep_every_payload(tmp_path: Path) -> None:
    barrier = Barrier(8)

    def create(index: int) -> Path:
        barrier.wait(timeout=10)
        return nomad.create_secure_zip(
            [("data.txt", str(index).encode())],
            archive_name=ARCHIVE_NAME,
            target_dir=tmp_path,
        )

    with ThreadPoolExecutor(max_workers=8) as pool:
        paths = list(pool.map(create, range(8)))
    assert len(set(paths)) == 8
    for index, path in enumerate(paths):
        assert _contents(path) == {"data.txt": str(index).encode()}


def test_default_name_is_unique_even_with_identical_uuid_and_clock(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(nomad, "datetime", FrozenDateTime)
    monkeypatch.setattr(nomad.uuid, "uuid4", lambda: SimpleNamespace(hex="a" * 32))
    first = nomad.create_secure_zip([("data.txt", b"first")])
    second = nomad.create_secure_zip([("data.txt", b"second")])
    assert first != second
    assert _contents(first) == {"data.txt": b"first"}
    assert _contents(second) == {"data.txt": b"second"}


def test_preexisting_archive_is_unchanged_and_still_editable(tmp_path: Path) -> None:
    legacy = tmp_path / ARCHIVE_NAME
    with zipfile.ZipFile(legacy, "w") as archive:
        archive.writestr("legacy.txt", b"preserve")
    original = legacy.read_bytes()
    created = nomad.create_secure_zip(
        [("data.txt", b"new")], archive_name=ARCHIVE_NAME, target_dir=tmp_path
    )
    assert created != legacy
    assert legacy.read_bytes() == original
    assert nomad.append_files_to_zip(legacy, [("extra.txt", b"extra")]) == legacy
    assert nomad.add_metadata_to_zip(legacy, [("meta.yaml", "name: legacy")]) == legacy
    assert _contents(legacy) == {
        "legacy.txt": b"preserve",
        "extra.txt": b"extra",
        "meta.yaml": b"name: legacy",
    }


@pytest.mark.parametrize(
    "stage", ["allocation", "zip_open", "raw", "metadata", "zip_close"]
)
def test_creation_errors_remove_only_the_request_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, stage: str
) -> None:
    legacy = tmp_path / ARCHIVE_NAME
    with zipfile.ZipFile(legacy, "w") as archive:
        archive.writestr("legacy.txt", b"other request")
    before = {p: p.read_bytes() for p in tmp_path.iterdir()}
    original_write = zipfile.ZipFile.writestr
    original_close = zipfile.ZipFile.close

    def fail(*_args, **_kwargs):
        raise OSError("synthetic creation failure")

    def write(archive, name, data, *args, **kwargs):
        if (stage == "raw" and name == "bad.txt") or (
            stage == "metadata" and name == "meta.yaml"
        ):
            fail()
        return original_write(archive, name, data, *args, **kwargs)

    def close(archive):
        was_open = archive.fp is not None
        original_close(archive)
        if was_open:
            fail()

    with monkeypatch.context() as patch:
        if stage == "allocation":
            patch.setattr(nomad.tempfile, "NamedTemporaryFile", fail)
        elif stage == "zip_open":
            patch.setattr(nomad.zipfile, "ZipFile", fail)
        elif stage == "zip_close":
            patch.setattr(zipfile.ZipFile, "close", close)
        else:
            patch.setattr(zipfile.ZipFile, "writestr", write)
        with pytest.raises(OSError, match="synthetic creation failure"):
            nomad.create_secure_zip(
                [("good.txt", b"partial"), ("bad.txt", b"bad")],
                metadata_files=[("meta.yaml", "name: sample")],
                archive_name=ARCHIVE_NAME,
                target_dir=tmp_path,
            )
    assert {p: p.read_bytes() for p in tmp_path.iterdir()} == before
    assert _contents(legacy) == {"legacy.txt": b"other request"}


def _experiment(client: TestClient, headers: dict) -> str:
    response = client.post(
        f"{settings.API_V1_STR}/experiments/",
        json={"name": "Archive collisions"},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    return response.json()["id"]


def _request(experiment_id: str) -> str:
    return json.dumps(
        {
            "experiment_id": experiment_id,
            "experiment_name": "Archive collisions",
            "substrates": [],
            "measurement_files": [],
            "device_groups": [],
        }
    )


def test_same_second_uploads_preserve_yaml_references_and_return_actual_paths(
    client: TestClient,
    normal_user_token_headers: dict,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    experiment_id = _experiment(client, normal_user_token_headers)
    archives = {
        "data.txt.archive.yaml": {
            "data": {
                "jv_file": "data.txt",
                "samples": [{"reference": "../upload/raw/sample.archive.yaml#/data"}],
            }
        },
        "sample.archive.yaml": {"data": {"name": "sample"}},
    }
    monkeypatch.setattr(routes, "create_nomad_metadata_yaml", lambda **kwargs: archives)
    paths = []
    for content in (b"first", b"second"):
        response = client.post(
            f"{BASE}/upload/files",
            headers=normal_user_token_headers,
            data={
                "experiment_id": experiment_id,
                "request_json": _request(experiment_id),
            },
            files={"files": ("data.txt", content, "text/plain")},
        )
        assert response.status_code == 200, response.text
        result = response.json()
        path = Path(result["archive_path"])
        assert result["archive_name"] == path.name
        assert result["total_size"] == path.stat().st_size
        assert path.name.startswith(f"{experiment_id[:8]}_20261221_120000")
        paths.append(path)
    assert paths[0] != paths[1]
    for path, content in zip(paths, (b"first", b"second"), strict=True):
        entries = _contents(path)
        assert entries["data.txt"] == content
        metadata = yaml.safe_load(entries["data.txt.archive.yaml"])["data"]
        assert metadata["jv_file"] in entries
        assert (
            metadata["samples"][0]["reference"]
            == "../upload/raw/sample.archive.yaml#/data"
        )
        assert "sample.archive.yaml" in entries


def test_concurrent_same_user_requests_return_independent_valid_archives(
    client: TestClient,
    normal_user_token_headers: dict,
) -> None:
    experiment_id = _experiment(client, normal_user_token_headers)
    barrier = Barrier(4)

    def upload(index):
        barrier.wait(timeout=10)
        response = client.post(
            f"{BASE}/upload/files",
            headers=normal_user_token_headers,
            data={"experiment_id": experiment_id},
            files={"files": ("data.txt", str(index).encode(), "text/plain")},
        )
        assert response.status_code == 200, response.text
        return Path(response.json()["archive_path"])

    with ThreadPoolExecutor(max_workers=4) as pool:
        paths = list(pool.map(upload, range(4)))
    assert len(set(paths)) == 4
    assert len({path.parent for path in paths}) == 1
    for index, path in enumerate(paths):
        assert _contents(path) == {"data.txt": str(index).encode()}


def test_imported_prepare_twice_in_one_second_retains_both_archives(
    client: TestClient,
    normal_user_token_headers: dict,
    db: Session,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    experiment_id, _, _ = _setup(db, monkeypatch, tmp_path / "sources")
    paths = []
    for _ in range(2):
        response = client.post(
            f"{BASE}/imported/prepare",
            headers=normal_user_token_headers,
            data={"experiment_id": str(experiment_id)},
        )
        assert response.status_code == 200, response.text
        paths.append(Path(response.json()["archive_path"]))
    assert paths[0] != paths[1]
    for path in paths:
        entries = _contents(path)
        assert entries["jv.txt"] == b"jv data"
        assert any(name.endswith(".archive.yaml") for name in entries)


def test_failed_direct_uploads_retain_distinct_sources_and_stashed_payloads(
    client: TestClient,
    normal_user_token_headers: dict,
    db: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    experiment_id = _experiment(client, normal_user_token_headers)
    monkeypatch.setattr(settings, "NOMAD_MOCK_MODE", True)
    monkeypatch.setattr(routes, "get_nomad_token", lambda: "mock-token")
    monkeypatch.setattr(routes, "create_nomad_metadata_yaml", lambda **kwargs: {})
    paths = []

    def fail_upload(zip_path, **_kwargs):
        paths.append(zip_path)
        raise nomad.NomadUploadError("synthetic upload failure")

    monkeypatch.setattr(routes, "upload_to_nomad", fail_upload)
    for content in (b"first", b"second"):
        response = client.post(
            f"{BASE}/upload/nomad",
            headers=normal_user_token_headers,
            data={"request_json": _request(experiment_id)},
            files={"files": ("data.txt", content, "text/plain")},
        )
        assert response.status_code == 200, response.text
        assert response.json()["success"] is False
    assert len(paths) == len(set(paths)) == 2
    for path, content in zip(paths, (b"first", b"second"), strict=True):
        assert _contents(path) == {"data.txt": content}
    logs = db.exec(
        select(NomadUploadLog).where(
            NomadUploadLog.experiment_id == uuid.UUID(experiment_id)
        )
    ).all()
    assert len(logs) == 2
    stashed = [Path(row.archive_stash_path) for row in logs]
    assert len(set(stashed)) == 2
    assert {_contents(path)["data.txt"] for path in stashed} == {b"first", b"second"}


def test_legacy_named_archive_keeps_owner_checks_and_discard_behavior(
    client: TestClient,
    db: Session,
    archive_root: Path,
) -> None:
    owner, headers = _make_user(db)
    _, other_headers = _make_user(db)
    directory = archive_root / str(owner.id)
    directory.mkdir(parents=True)
    legacy = directory / ARCHIVE_NAME
    with zipfile.ZipFile(legacy, "w") as archive:
        archive.writestr("legacy.txt", b"original")
    original = legacy.read_bytes()
    response = client.post(
        f"{BASE}/metadata/preview", headers=headers, data={"archive_path": str(legacy)}
    )
    assert response.status_code == 200
    for endpoint in ("metadata/preview", "upload/archive/discard"):
        response = client.post(
            f"{BASE}/{endpoint}",
            headers=other_headers,
            data={"archive_path": str(legacy)},
        )
        assert response.status_code == 403
        assert legacy.read_bytes() == original
    response = client.post(
        f"{BASE}/upload/archive/discard",
        headers=headers,
        data={"archive_path": str(legacy)},
    )
    assert response.status_code == 200
    assert response.json()["success"] is True
    assert not legacy.exists()
