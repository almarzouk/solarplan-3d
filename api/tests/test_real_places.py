import math
import zlib
from itertools import pairwise
from pathlib import Path

import numpy as np
import pytest
from conftest import demo, payload, signed_in, simulated
from sqlalchemy import delete, select

from app.core.db import session_scope
from app.models import GeocodeCache, OfficialBuilding
from app.schemas import DesignPayload
from app.services import geocoding, layouts, lod2

FIXTURE = Path(__file__).parent / "fixtures" / "lod2_bonn.gml"
HOUSE = "DENW36AL10009nrJ"


@pytest.fixture(scope="module", autouse=True)
def house():
    """Five buildings of the official Bonn tile; the house in the middle has neighbours attached on two sides."""
    with FIXTURE.open("rb") as f:
        rows = list(lod2.parse(f))
    with session_scope() as db:
        for r in rows:
            db.merge(OfficialBuilding(**(r | {"data": zlib.compress(r["data"].encode()), "region": "bonn", "active": True})))
        db.commit()
        b = db.scalar(select(OfficialBuilding).where(OfficialBuilding.source_id == HOUSE))
        lat, lon = lod2.latlon(b.x, b.y)
        yield {"id": b.id, "lat": lat, "lon": lon, "x": b.x, "y": b.y}


def official(h: dict, **kw) -> dict:
    return payload(
        location={"lat": h["lat"], "lon": h["lon"], "label": "Bonn", "state": "NW"},
        building={"source": "official", "id": h["id"]} | kw,
    )


def test_state_of_a_measured_building_is_not_taken_from_the_browser(house) -> None:
    p = official(house)
    p["location"]["state"] = "BY"
    with session_scope() as db:
        assert layouts.context(db, DesignPayload.model_validate(p)).setback.state == "NW"


def test_true_north_matches_independent_geodesy(house) -> None:
    """Two points 100 m apart on the map grid, compared with the azimuth and distance on the ellipsoid."""
    from pyproj import Geod

    x, y = house["x"], house["y"]
    e, n = lod2.true_north(np.array([[60.0, 80.0]]), x, y)[0]
    (la1, lo1), (la2, lo2) = lod2.latlon(x, y), lod2.latlon(x + 60, y + 80)
    az, _, dist = Geod(ellps="GRS80").inv(lo1, la1, lo2, la2)
    assert math.degrees(math.atan2(e, n)) % 360 == pytest.approx(az % 360, abs=0.01)
    assert math.hypot(e, n) == pytest.approx(dist, abs=0.005)


def test_pick_a_building_and_get_its_measured_roof(client, house) -> None:
    r = client.post("/api/v1/designer/buildings", json={"lat": house["lat"], "lon": house["lon"]}).json()
    assert r["covered"] and r["items"][0]["id"] == house["id"]
    assert "NRW" in r["attribution"]
    g = client.post("/api/v1/designer/geometry", json={"building": official(house)["building"]}).json()
    assert sorted(round(f["pitch"], 1) for f in g["faces"]) == [13.2, 33.4]
    assert len(g["neighbours"]) == 4
    assert g["aerial"]["rotation"] == pytest.approx(1.476, abs=0.01)


def test_party_walls_are_found_and_kept_clear(client, house) -> None:
    with session_scope() as db:
        b, _ = lod2.make_building(db, house["id"], 0, 1)
    assert len(b.party_edges) == 2
    c = client.post("/api/v1/designer/check", json=official(house)).json()
    f = max(c["building"]["faces"], key=lambda f: f["area"])
    wide = max(p[0] for p in f["outline"]) - min(p[0] for p in f["outline"])
    free = max(p[0] for r in f["usable"] for p in r) - min(p[0] for r in f["usable"] for p in r)
    assert wide - free >= 2.4  # 1.25 m on both sides


def test_corrections_change_height_and_pitch(client, house) -> None:
    a = client.post("/api/v1/designer/geometry", json={"building": official(house)["building"]}).json()
    b = client.post("/api/v1/designer/geometry", json={"building": official(house, height_offset=1.0)["building"]}).json()
    c = client.post("/api/v1/designer/geometry", json={"building": official(house, pitch_factor=1.2)["building"]}).json()
    assert b["height"] - a["height"] == pytest.approx(1.0, abs=1e-3)
    assert max(f["pitch"] for f in c["faces"]) > max(f["pitch"] for f in a["faces"]) + 3


def test_simulation_uses_the_neighbours(client, house) -> None:
    p = official(house)
    face = max(client.post("/api/v1/designer/check", json=p).json()["building"]["faces"], key=lambda f: f["usable_area"])["id"]
    r = client.post("/api/v1/designer/fill", json={"design": p, "area": {"id": "A", "face": face}, "max_modules": 6})
    got = simulated(client, p | {"modules": r.json()["modules"]})
    assert got["result"]["assumptions"]["building"]["neighbours"] == 4
    assert got["result"]["pv_kwh"]["mean"] > 0


def test_building_cannot_be_moved_to_another_place(client, house) -> None:
    p = official(house) | {"location": {"lat": 48.0, "lon": 7.85, "label": "", "state": "BW"}}
    assert client.post("/api/v1/designer/check", json=p).json()["code"] == "location_mismatch"
    p["building"]["id"] = "0" * 20
    assert client.post("/api/v1/designer/check", json=p).json()["code"] == "unknown_building"


def test_outside_the_two_cities(client) -> None:
    r = client.post("/api/v1/designer/buildings", json={"lat": 53.55, "lon": 9.99}).json()
    assert r == {"covered": False, "items": [], "attribution": "", "licence_url": ""}


def test_address_search_is_cached_and_stores_no_plain_query(client, monkeypatch) -> None:
    calls = []
    answer = [
        {
            "lat": "50.7",
            "lon": "7.1",
            "address": {"road": "Musterweg", "house_number": "1", "postcode": "53111", "city": "Bonn", "state": "Nordrhein-Westfalen"},
        }
    ]
    monkeypatch.setattr(geocoding, "_fetch", lambda q: calls.append(q) or answer)
    for q in ("Musterweg 1 Bonn", "  musterweg 1   BONN "):
        r = client.post("/api/v1/designer/address-search", json={"query": q}).json()
        assert r["items"] == [{"label": "Musterweg 1, 53111 Bonn", "lat": 50.7, "lon": 7.1, "state": "NW", "exact": True}]
    assert len(calls) == 1
    with session_scope() as db:
        assert all("musterweg" not in k for k in db.scalars(select(GeocodeCache.key)))
        db.execute(delete(GeocodeCache))
        db.commit()


def test_geocoder_waits_a_second_between_requests(monkeypatch) -> None:
    import time

    class Answer:
        def raise_for_status(self) -> None: ...
        def json(self) -> list:
            return []

    at = []
    monkeypatch.setattr(geocoding.httpx, "get", lambda *a, **k: at.append(time.monotonic()) or Answer())
    for i in range(3):
        geocoding._fetch(f"q{i}")
    assert min(b - a for a, b in pairwise(at)) >= 1.0


def test_address_search_down_is_a_clear_error(client, monkeypatch) -> None:
    def fail(*a, **k):
        raise geocoding.httpx.ConnectError("down")

    monkeypatch.setattr(geocoding.httpx, "get", fail)
    r = client.post("/api/v1/designer/address-search", json={"query": "Nirgendwo 5"})
    assert (r.status_code, r.json()["code"]) == (503, "address_search_down")


def test_demo_account_may_search_and_pick(house) -> None:
    c = demo("customer")
    assert c.post("/api/v1/designer/buildings", json={"lat": house["lat"], "lon": house["lon"]}).status_code == 200
    assert signed_in("kunde").post("/api/v1/designer/geometry", json={"building": official(house)["building"]}).status_code == 200
