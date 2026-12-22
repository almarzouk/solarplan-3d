"""Building models on demand: which tiles, the queue, failures, limits and renewal. The files come from tests/fixtures/lod2."""

import json
import shutil
import zipfile
import zlib
from collections import Counter
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from conftest import payload
from sqlalchemy import delete, func, select, update

from app.core.config import get_settings
from app.core.db import session_scope
from app.models import BuildingTile, OfficialBuilding
from app.services import lod2, tiles

SAMPLES = Path(__file__).parent / "fixtures" / "lod2"
BONN = SAMPLES / "LoD2_32_365_5621_1_NW.gml"
HOUSE = "DENW36AL10009nrJ"


@pytest.fixture(autouse=True)
def empty():
    def clear() -> None:
        with session_scope() as db:
            db.execute(delete(OfficialBuilding))
            db.execute(delete(BuildingTile))

    clear()
    yield
    clear()


@pytest.fixture
def worker(monkeypatch):
    """The work waits for the worker, as on the server; the fixture is one turn of it."""
    monkeypatch.setattr(get_settings(), "jobs_inline", False)

    def turn() -> bool:
        with session_scope() as db:
            return tiles.work(db)

    return turn


def ask(client, x: float = 365542, y: float = 5621500) -> dict:
    lat, lon = lod2.latlon(x, y)
    r = client.post("/api/v1/designer/buildings", json={"lat": lat, "lon": lon})
    assert r.status_code == 200, r.text
    return r.json()


def older(age: timedelta) -> None:
    with session_scope() as db:
        db.execute(update(BuildingTile).values(requested_at=BuildingTile.requested_at - age))


def stored() -> dict[str, str]:
    with session_scope() as db:
        return {t.id: t.status for t in db.scalars(select(BuildingTile))}


def buildings(text: str = "") -> list[dict]:
    """The five sample buildings; `text` makes them a changed version."""
    with BONN.open("rb") as f:
        rows = list(lod2.parse(f))
    return [r | {"id": (text + r["id"])[:20], "data": zlib.compress(r["data"].encode())} for r in rows]


@pytest.mark.parametrize(
    ("x", "y", "names"),
    [
        (365_500, 5_621_500, ["NW-365-5621"]),  # middle of a tile, far from the neighbouring states
        (365_950, 5_621_500, ["NW-365-5621", "NW-366-5621"]),
        (365_950, 5_621_950, ["NW-365-5621", "NW-365-5622", "NW-366-5621", "NW-366-5622"]),
        (388_636, 5_789_500, ["NI-388-5789", "NW-388-5789"]),  # Neuenkirchen near Rheine: the border is close, so both states
        (384_569, 5_839_489, ["NI-384-5839"]),  # Meppen
        (513_224, 5_402_793, ["BW-513-5402"]),  # Stuttgart: 2 km tiles, odd east and even north
        (512_950, 5_401_950, ["BW-511-5400", "BW-511-5402", "BW-513-5400", "BW-513-5402"]),
        (691_000, 5_335_000, []),  # München
    ],
)
def test_tiles_around_a_point(x, y, names) -> None:
    assert tiles.around(x, y) == names


def test_first_visitor_waits_for_the_worker_and_the_next_does_not(client, worker) -> None:
    first = ask(client, 365542, 5621800)
    assert (first["status"], first["items"]) == ("loading", [])
    assert ask(client, 365542, 5621800)["status"] == "loading"
    assert stored() == {"NW-365-5621": "queued"}
    assert worker() and not worker()
    got = ask(client, 365542, 5621800)
    assert (got["status"], got["items"]) == ("ready", [])  # known area, but nothing stands at this point
    assert stored() == {"NW-365-5621": "done"}


def test_a_survey_that_does_not_answer(client, worker, monkeypatch) -> None:
    calls: Counter[str] = Counter()

    def down(name: str) -> None:
        calls[name] += 1
        raise httpx.ConnectError("down")

    monkeypatch.setattr(tiles, "_read", down)
    ask(client)
    worker()
    assert ask(client)["status"] == "unavailable" and not worker()
    assert calls == {"NW-365-5621": 2}
    older(tiles.PATIENCE + timedelta(seconds=1))
    assert ask(client)["status"] == "loading"


def test_one_state_out_of_order_does_not_hide_the_other(client, worker, monkeypatch) -> None:
    """In Neuenkirchen both states are asked. The buildings of North Rhine-Westphalia count even if Lower Saxony fails."""

    def read(name: str) -> list[dict]:
        if name.startswith("NI"):
            raise httpx.ConnectError("down")
        return [r | {"x": 388_636.0, "y": 5_789_500.0} for r in buildings()[:1]]

    monkeypatch.setattr(tiles, "_read", read)
    ask(client, 388_636, 5_789_500)
    while worker():
        pass
    got = ask(client, 388_636, 5_789_500)
    assert (got["status"], len(got["items"]), got["items"][0]["state"]) == ("ready", 1, "NW")


def test_outside_the_three_states(client) -> None:
    assert ask(client, 691_000, 5_335_000) == {"status": "outside", "items": [], "sources": []}  # München: nothing to ask for
    assert ask(client, 565_500, 5_934_500)["status"] == "outside"  # Hamburg: near Lower Saxony, whose survey has no such tile
    assert set(stored().values()) == {"absent"}


def test_new_version_after_a_year_leaves_saved_designs_alone(client, worker, monkeypatch) -> None:
    version = {"text": ""}
    monkeypatch.setattr(tiles, "_read", lambda name: buildings(version["text"]) if name == "NW-365-5621" else None)
    ask(client, 365542, 5621985)
    while worker():
        pass
    old = ask(client, 365542, 5621985)["items"]
    assert len(old) == 5
    version["text"] = "new"
    older(tiles.RENEW + timedelta(days=1))
    assert [b["id"] for b in ask(client, 365542, 5621985)["items"]] == [b["id"] for b in old]  # nobody waits for the renewal
    while worker():
        pass
    new = ask(client, 365542, 5621985)["items"]
    assert len(new) == 5 and not {b["id"] for b in new} & {b["id"] for b in old}
    g = client.post("/api/v1/designer/geometry", json={"building": {"source": "official", "id": old[0]["id"]}})
    assert g.status_code == 200


def test_failed_renewal_keeps_the_old_buildings_and_is_tried_again_soon(client, worker, monkeypatch) -> None:
    ask(client)
    worker()
    loaded = tiles._read

    def down(name: str) -> None:
        raise httpx.ConnectError("down")

    monkeypatch.setattr(tiles, "_read", down)
    older(tiles.RENEW + timedelta(days=1))
    ask(client)
    worker()
    assert ask(client)["status"] == "ready" and stored() == {"NW-365-5621": "failed"}
    with session_scope() as db:
        assert db.scalar(select(func.count()).where(OfficialBuilding.active)) == 5
    monkeypatch.setattr(tiles, "_read", loaded)
    older(tiles.PATIENCE + timedelta(seconds=1))
    ask(client)
    assert worker() and stored() == {"NW-365-5621": "done"}


def test_visitors_and_disk_have_limits(client, worker, monkeypatch) -> None:
    monkeypatch.setattr(tiles, "PER_VISITOR", 3)
    assert [ask(client, 300_500 + 1000 * i, 5_621_500)["status"] for i in range(4)] == ["loading"] * 3 + ["unavailable"]
    monkeypatch.setattr(tiles, "PER_VISITOR", 1000)
    monkeypatch.setattr(tiles, "MAX_WAITING", 3)
    assert ask(client, 310_500)["status"] == "unavailable"
    while worker():
        pass
    monkeypatch.setattr(get_settings(), "buildings_max_tiles", 0)
    assert ask(client, 310_500)["status"] == "unavailable"
    with session_scope() as db:
        assert db.scalar(select(func.count()).select_from(BuildingTile)) == 3


def test_a_hall_counts_from_its_wall(client) -> None:
    """The address of a company is often at the gate: 20 m from the wall and 100 m from the middle of a hall of 160 by 60 m."""
    ring = [-80_000, -30_000, 80_000, -30_000, 80_000, 30_000, -80_000, 30_000]
    roof = [v for i in range(0, 8, 2) for v in (ring[i], ring[i + 1], 8000)]
    data = zlib.compress(json.dumps({"r": [roof], "w": [], "f": ring}).encode())
    with session_scope() as db:
        now = datetime.now(UTC)
        db.add(BuildingTile(id="NW-365-5621", status="done", requested_at=now, loaded_at=now))
        db.flush()
        db.add(
            OfficialBuilding(
                id="a" * 20, tile_id="NW-365-5621", source_id="hall", x=365_600.0, y=5_621_500.0, ground=50, height=8, data=data
            )
        )
    [hall] = ask(client, 365_500)["items"]
    assert hall["distance"] == pytest.approx(20, abs=0.1)
    assert ask(client, 365_470)["items"] == []


def test_reading_the_files(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(get_settings(), "buildings_fixture_dir", str(tmp_path))
    with zipfile.ZipFile(tmp_path / "LoD2_32_513_5402_2_bw.zip", "w") as z:
        z.write(BONN, "a/one.gml")
        z.writestr("readme.txt", "not a model")
    shutil.copy(BONN, tmp_path / "LoD2_32_365_5621_1_NW.gml")
    assert len(tiles._read("BW-513-5402") or []) == len(tiles._read("NW-365-5621") or []) == 5
    assert tiles._read("NI-385-5820") is None
    monkeypatch.setattr(tiles, "MAX_BYTES", 1000)
    with pytest.raises(ValueError, match="too large"):
        tiles._read("BW-513-5402")


def test_answers_of_a_survey(monkeypatch, tmp_path) -> None:
    monkeypatch.setattr(get_settings(), "buildings_source", "survey")
    asked = []

    def survey_says(status: int) -> None:
        @contextmanager
        def stream(method: str, url: str, **_: object):
            asked.append(url)
            yield httpx.Response(status, content=b"x" * 2000, request=httpx.Request(method, url))

        monkeypatch.setattr(tiles.httpx, "stream", stream)

    url = "https://example.org/a.gml"
    with (tmp_path / "a").open("wb") as f:
        survey_says(200)
        assert tiles._download(url, f) and f.tell() == 2000
        monkeypatch.setattr(tiles, "MAX_BYTES", 1000)
        with pytest.raises(ValueError, match="too large"):
            tiles._download(url, f)
        for status in (302, 403, 500):
            survey_says(status)
            with pytest.raises(httpx.HTTPStatusError):
                tiles._download(url, f)
        survey_says(404)
        assert not tiles._download(url, f)
        assert tiles._read("NI-385-5820") is None
        assert asked[-1].endswith("/LoD2_32_385_5820_1_ni.gml")


def test_source_note_carries_the_year_of_the_download(client) -> None:
    ask(client, 365542, 5621985)
    with session_scope() as db:
        db.execute(update(BuildingTile).values(loaded_at=datetime(2025, 6, 1, tzinfo=UTC)))
        b = db.scalar(select(OfficialBuilding).where(OfficialBuilding.source_id == HOUSE))
        assert tiles.credit(b) == "Geobasis NRW, dl-de/zero-2-0"
        db.add(BuildingTile(id="NI-385-5820", status="done", requested_at=datetime.now(UTC), loaded_at=datetime(2025, 6, 1, tzinfo=UTC)))
        db.flush()
        db.execute(update(OfficialBuilding).values(tile_id="NI-385-5820"))
        db.commit()
        db.expire_all()
        assert tiles.credit(b) == "© GeoBasis-DE/LGLN 2025, Daten geändert"
    p = payload(building={"source": "official", "id": b.id})
    assert (
        client.post("/api/v1/designer/geometry", json={"building": p["building"]})
        .json()["aerial"]["attribution"]
        .startswith("© GeoBasis-DE/LGLN 20")
    )


def test_whole_area_before_a_presentation(client, worker, monkeypatch) -> None:
    with session_scope() as db:
        lat, lon = lod2.latlon(365_500, 5_621_500)
        assert tiles.queue_area(db, lat, lon, 1) == 9
        assert tiles.queue_area(db, lat, lon, 1) == 0
    monkeypatch.setattr(tiles, "MAX_WAITING", 1)
    assert ask(client, 300_500)["status"] == "loading"  # a visitor elsewhere is not refused and comes first
    assert worker() and stored()["NW-300-5621"] == "absent"
    assert Counter(stored().values()) == {"queued": 9, "absent": 1}
    while worker():
        pass
    assert Counter(stored().values()) == {"absent": 9, "done": 1}
