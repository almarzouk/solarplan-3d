"""Building models on demand: which tiles, the queue, failures, limits and renewal. The files come from tests/fixtures/lod2."""

import json
import shutil
import zipfile
import zlib
from collections import Counter
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from io import BytesIO
from pathlib import Path

import httpx
import pytest
from conftest import payload
from solarengine.geometry import build_from_surfaces
from sqlalchemy import delete, func, select, update

from app.core.config import get_settings
from app.core.db import session_scope
from app.models import BuildingTile, OfficialBuilding
from app.seed import seeder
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


def test_a_survey_out_of_reach_fails_once_and_is_asked_again_later(client, worker, monkeypatch) -> None:
    answers, corner = tiles._read, (365_950, 5_621_950)  # four tiles

    def down(name: str) -> None:
        raise httpx.ConnectTimeout("down")

    ask(client, 384_569, 5_839_489)  # Meppen: another survey
    assert ask(client, *corner)["status"] == "loading"
    monkeypatch.setattr(tiles, "_read", down)
    worker()
    assert ask(client, *corner)["status"] == "unavailable"
    assert sorted(stored().values()) == ["failed"] * 4 + ["queued"]

    monkeypatch.setattr(tiles, "_read", answers)
    assert worker() and not worker()  # Meppen
    with session_scope() as db:
        db.execute(update(BuildingTile).where(BuildingTile.id == "NW-366-5621").values(status="running"))  # the worker was stopped here
    older(tiles.RETRY + timedelta(seconds=1))
    while worker():
        pass
    assert stored()["NW-365-5621"] == "done" and set(stored().values()) == {"done", "absent"}
    assert ask(client, *corner)["status"] == "ready"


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


def test_the_nightly_reset_keeps_the_buildings(client, monkeypatch) -> None:
    monkeypatch.setattr(seeder, "add_designs", lambda db, people: None)
    monkeypatch.setattr(seeder, "add_orders", lambda db, people: None)
    before = ask(client, 365_542, 5_621_985)["items"]
    seeder.reset()
    assert stored()["NW-365-5621"] == "done"
    assert len(before) == 5 and ask(client, 365_542, 5_621_985)["items"] == before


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


def add_flat(key: str, x: float, length: int, width: int, height: int = 8, function: str | None = None) -> str:
    """A flat building in the middle of a Bonn tile; the numbers are metres."""
    ring = [k * 500 for k in (-length, -width, length, -width, length, width, -length, width)]
    roof = [v for i in range(0, 8, 2) for v in (ring[i], ring[i + 1], height * 1000)]
    data = zlib.compress(json.dumps({"r": [roof], "w": [], "f": ring}).encode())
    with session_scope() as db:
        now = datetime.now(UTC)
        db.merge(BuildingTile(id="NW-365-5621", status="done", requested_at=now, loaded_at=now))
        db.flush()
        row = OfficialBuilding(id=key * 20, tile_id="NW-365-5621", source_id=key, x=x, y=5_621_500.0, ground=50, height=height, data=data)
        row.function = function
        db.add(row)
    return key * 20


def test_a_hall_counts_from_its_wall(client) -> None:
    """The address of a company is often at the gate: 20 m from the wall and 100 m from the middle of a hall of 160 by 60 m."""
    add_flat("a", 365_600, 160, 60)
    [hall] = ask(client, 365_500)["items"]
    assert hall["distance"] == pytest.approx(20, abs=0.1)
    assert ask(client, 365_470)["items"] == []


def test_a_hall_has_neighbours_and_a_larger_picture(client) -> None:
    hall, tower, house = add_flat("a", 365_500, 160, 60), add_flat("b", 365_594, 20, 20, 30), add_flat("c", 365_380, 10, 10)
    with session_scope() as db:
        _, near = lod2.make_building(db, hall, 0, 1)
        assert len(near) == 2  # 94 and 120 m between the middles, 4 and 35 m between the walls
        assert [tiles.aerial_size(lod2.get(db, i)) for i in (hall, tower, house)] == [240, 100, 100]
    assert len(ask(client, 365_500)["items"]) == 2  # the map reaches to the corners of the hall and shows what stands there


def test_the_hall_behind_the_office_is_known(client) -> None:
    add_flat("a", 365_500, 160, 60), add_flat("b", 365_585, 10, 8), add_flat("c", 365_600, 10, 8)
    office, hall, other = ask(client, 365_586)["items"]
    assert [round(b["distance"]) for b in (office, hall, other)] == [0, 6, 9]
    assert [b["attached"] for b in (office, hall, other)] == [True, True, False]


def test_buildings_for_work_belong_together(client) -> None:
    """Office, passage, hall and the home at its other end, wall to wall in one line. A home leans against the hall but does not lead any further."""
    work, home = "31001_2000", "31001_1000"
    row = [("a", 365_500, 20, work), ("b", 365_515, 10, work), ("c", 365_540, 40, work), ("d", 365_565, 10, home), ("e", 365_580, 20, work)]
    for key, x, length, function in row:
        add_flat(key, x, length, 20, function=function)
    items = sorted(ask(client, 365_500)["items"], key=lambda b: b["distance"])
    assert [(b["use"], b["attached"]) for b in items] == [("work", True)] * 3
    items = sorted(ask(client, 365_530)["items"], key=lambda b: b["footprint"][0][0])
    assert [(b["id"][0], b["use"], b["attached"]) for b in items] == [
        ("a", "work", True), ("b", "work", True), ("c", "work", True), ("d", "home", True), ("e", "work", False),
    ]  # fmt: skip


def test_the_survey_says_what_a_building_is_for(client, worker) -> None:
    def visit(x: float, y: float) -> list[dict]:
        ask(client, x, y)
        while worker():
            pass
        return ask(client, x, y)["items"]

    def uses(items: list[dict]) -> list[str]:
        return sorted(b["use"] or "?" for b in items)

    assert uses(visit(385_684.7, 5_820_488)) == ["home"] * 3 + ["work"] * 2
    items = visit(365_542, 5_621_985)
    assert uses(items) == ["home"] * 4 + ["work"]
    g = client.post("/api/v1/designer/geometry", json={"building": {"source": "official", "id": items[0]["id"]}}).json()
    assert g["use"] == items[0]["use"] and {n["use"] for n in g["neighbours"]} == {"home", "work"}

    # Read before the column existed: the buildings stay the same ones, and the next download adds what they are for.
    with session_scope() as db:
        db.execute(update(OfficialBuilding).values(function=None))
    older(tiles.RENEW + timedelta(days=1))
    assert uses(ask(client, 365_542, 5_621_985)["items"]) == ["?"] * 5
    assert visit(365_542, 5_621_985) == items


def test_filling_a_very_large_hall(client) -> None:
    def fill(key: str, **area) -> dict:
        lat, lon = lod2.latlon(365_500, 5_621_500)
        p = payload(location={"lat": lat, "lon": lon, "label": "", "state": "NW"}, building={"source": "official", "id": key})
        return client.post("/api/v1/designer/fill", json={"design": p, "area": {"id": "A", "face": "R1", "mode": "south"} | area}).json()

    got = fill(add_flat("a", 365_500, 190, 180))
    assert got["limited"] and 200 < len(got["modules"]) < 260  # 100 kWp
    huge = add_flat("b", 365_500, 390, 180)
    assert fill(huge)["code"] == "area_too_large"
    assert len(fill(huge, polygon=[[10, 10], [40, 10], [40, 30], [10, 30]])["modules"]) > 50


COURTYARD = "0 0 9 30 0 9 30 20 9 0 20 9 0 0 9"
OPENING = "10 5 9 10 15 9 20 15 9 20 5 9 10 5 9"


@pytest.mark.parametrize(
    "roof",
    [
        f"<gml:exterior>{COURTYARD}</gml:exterior><gml:interior>{OPENING}</gml:interior>",
        f"<gml:exterior>0 0 9 30 0 9 30 20 9 0 20 9 0 0 9 {OPENING} 0 0 9</gml:exterior>",  # there and back, as in Lower Saxony
    ],
)
def test_roof_around_a_courtyard(roof) -> None:
    def polygon(rings: str) -> str:
        for part in ("exterior", "interior"):
            rings = rings.replace(f"<gml:{part}>", f"<gml:{part}><gml:LinearRing><gml:posList>")
            rings = rings.replace(f"</gml:{part}>", f"</gml:posList></gml:LinearRing></gml:{part}>")
        return f"<gml:Polygon>{rings}</gml:Polygon>"

    text = f"""<core:CityModel xmlns:core="http://www.opengis.net/citygml/1.0" xmlns:bldg="{lod2.BLDG[1:-1]}" xmlns:gml="{lod2.GML[1:-1]}">
    <core:cityObjectMember><bldg:Building gml:id="school"><bldg:boundedBy><bldg:RoofSurface>{polygon(roof)}</bldg:RoofSurface></bldg:boundedBy>
    <bldg:boundedBy><bldg:GroundSurface>{polygon(f"<gml:exterior>{COURTYARD.replace(' 9', ' 0')}</gml:exterior>")}</bldg:GroundSurface>
    </bldg:boundedBy></bldg:Building></core:cityObjectMember></core:CityModel>"""
    [row] = lod2.parse(BytesIO(text.encode()))
    shape = lod2.shape(OfficialBuilding(**(row | {"data": zlib.compress(row["data"].encode())})))
    b = build_from_surfaces([r.tolist() for r in shape.roofs], [], [(float(x), float(y)) for x, y in shape.footprint])
    k = lod2.grid_factors(row["x"], row["y"])[1]
    assert [f.area * k * k for f in b.faces] == pytest.approx([250, 250], abs=0.1)  # 30 by 20 m without 10 by 10 m, in two halves
    assert b.faces[0].outline.is_valid and b.height == pytest.approx(9)


def test_lower_saxony_against_the_figures_of_the_survey(client) -> None:
    """The survey gives the roof angle (from the vertical) and the roof area of a gable roof; our geometry must arrive at the same."""
    got = ask(client, 385_684.7, 5_820_488)
    assert (got["status"], got["items"][0]["distance"], got["items"][0]["state"]) == ("ready", 0, "NI")
    assert got["sources"][0]["attribution"] == f"© GeoBasis-DE/LGLN {datetime.now(UTC).year}, Daten geändert"
    text = (SAMPLES / "LoD2_32_385_5820_1_ni.gml").read_text()
    [own] = [m for m in text.split("<core:cityObjectMember>") if 'gml:id="DENILD7300001dHT"' in m]
    angle, area = (float(own.split(f'name="{name}">')[1].split("<gen:value>")[1].split("<")[0]) for name in ("Dachneigung", "Dachflaeche"))
    with session_scope() as db:
        house = lod2.get(db, got["items"][0]["id"])
        b, near = lod2.make_building(db, house.id, 0, 1)
        k = lod2.grid_factors(house.x, house.y)[1]
    assert [f.pitch for f in b.faces] == pytest.approx([90 - angle] * 2, abs=0.02)
    assert sum(f.area for f in b.faces) * k * k == pytest.approx(area, abs=0.05)
    assert len(near) == 4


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


def test_check_of_the_sources(monkeypatch) -> None:
    survey, tile, image = (
        tiles.SURVEYS["NI"],
        "LoD2_32_385_5820_1_ni.gml",
        httpx.Response(200, content=b"jpeg", headers={"content-type": "image/jpeg"}),
    )
    monkeypatch.setattr(
        tiles.httpx,
        "get",
        lambda url, **_: httpx.Response(image.status_code, content=image.content, headers=image.headers, request=httpx.Request("GET", url)),
    )
    assert (SAMPLES / tile).exists() and tiles.check(survey)
    image.headers["content-type"] = "text/html"
    assert not tiles.check(survey)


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
