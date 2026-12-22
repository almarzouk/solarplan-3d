"""Findings of the security review: each one has a test that failed before the fix."""

import threading
import time
import uuid

import pytest
from conftest import demo, filled, payload, signed_in, simulated
from sqlalchemy import select, text

from app.core import security
from app.core.config import get_settings
from app.core.db import session_scope
from app.models import CatalogItem
from app.services import documents

API = "/api/v1"


@pytest.fixture
def visitor(client):
    """Somebody who registered, unlike the made-up people of the seeder."""
    r = client.post(
        f"{API}/auth/register", json={"email": f"{uuid.uuid4().hex}@example.org", "name": "Echte Person", "password": "ein-langes-passwort"}
    )
    assert r.status_code == 201
    yield client
    with session_scope() as db:
        db.execute(text("TRUNCATE projects, quotes CASCADE"))


def test_huge_roof_is_refused(client):
    h = 200
    b = payload()["building"] | {"footprint": [[-h, -h], [h, -h], [h, h], [-h, h]], "roof": "flat", "pitch": 0}
    r = client.post(f"{API}/designer/geometry", json={"building": b})
    assert r.status_code == 422 and r.json()["code"] == "roof_too_large"


def test_largest_roof_fills_quickly(client):
    b = payload()["building"] | {"footprint": [[-50, -50], [50, -50], [50, 50], [-50, 50]], "roof": "flat", "pitch": 0}
    t = time.monotonic()
    p = filled(client, None, {"mode": "south"}, building=b, segment="business")
    assert len(p["modules"]) > 200 and time.monotonic() - t < 5


def test_passwords_use_little_memory_and_few_slots():
    h = security.hash_password("ein-langes-passwort")
    assert "m=19456" in h and security.verify_password("ein-langes-passwort", h)
    done: list[bool] = []
    threads = [threading.Thread(target=lambda: done.append(security.verify_password("falsch", h))) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert done == [False] * 8


def test_csv_with_one_long_line(client):
    r = client.post(f"{API}/meter-uploads", files={"file": ("a.csv", b";" * 3_000_000)}, data={"unit": "kw"})
    assert r.status_code == 422 and r.json()["code"] == "meter_not_csv"


@pytest.mark.parametrize("name", ["A\nGesamtpreis 1 EUR", "A\u202eB", "A\u0000B"])
def test_names_have_no_control_characters(client, name):
    r = client.post(
        f"{API}/auth/register", json={"email": f"{uuid.uuid4().hex}@example.org", "name": name, "password": "ein-langes-passwort"}
    )
    assert r.status_code == 422


def test_zero_character_in_a_search():
    c = demo("planner")
    for path in ("projects", "designs"):
        assert c.get(f"{API}/{path}", params={"q": "a\x00b"}).status_code == 422


def test_long_words_can_break():
    out = documents._soft({"a": "x" * 60, "b": ["kurz", 3]})
    assert max(map(len, out["a"].split("\u200b"))) == 24 and out["b"] == ["kurz", 3]
    assert out["a"].replace("\u200b", "") == "x" * 60


def test_demo_staff_see_made_up_people_only(visitor):
    p = simulated(visitor, filled(visitor))
    d = visitor.post(f"{API}/designs", json={"simulation_id": p["id"], "name": "Privat"}).json()
    body = {"design_id": d["id"], "phone": "0151 1234567", "street": "Musterweg 1", "postcode": "53111", "town": "Bonn", "consent": True}
    order = visitor.post(f"{API}/projects", json=body).json()
    sim = visitor.get(f"{API}/designs/{d['id']}").json()["current"]["simulation_id"]
    paths = [
        f"projects/{order['id']}",
        f"projects/{order['id']}/design",
        f"designs/{d['id']}",
        f"designs/{d['id']}/versions/1",
        f"simulations/{sim}",
    ]
    for role, status in (("planner", 404), ("admin", 404)):
        c = demo(role)
        assert [c.get(f"{API}/{x}").status_code for x in paths] == [status] * len(paths)
        assert "Echte Person" not in c.get(f"{API}/projects?q=Echte").text + c.get(f"{API}/designs?q=Echte").text
    assert "Echte Person" not in demo("admin").get(f"{API}/admin/users?q=Echte").text + demo("admin").get(f"{API}/admin/audit").text
    real = signed_in("planung")
    assert [real.get(f"{API}/{x}").status_code for x in paths] == [200] * len(paths)


def test_demo_admin_does_not_see_login_addresses():
    body = demo("admin").get(f"{API}/admin/users?q=Pia").json()["items"]
    assert body and not any(u["email"] for u in body)
    assert signed_in("admin").get(f"{API}/admin/users?q=Pia").json()["items"][0]["email"]


def test_retired_module_cannot_be_calculated(client):
    p = filled(client)
    with session_scope() as db:
        db.scalar(select(CatalogItem).where(CatalogItem.code == "SP-450")).is_active = False
    try:
        r = client.post(f"{API}/simulations", json=p)
        assert r.status_code == 422 and r.json()["code"] == "module_retired"
    finally:
        with session_scope() as db:
            db.scalar(select(CatalogItem).where(CatalogItem.code == "SP-450")).is_active = True


def test_locking_ends_sessions(visitor):
    me = visitor.get(f"{API}/auth/me").json()["id"]
    admin = signed_in("admin")
    for active in (False, True):
        assert admin.patch(f"{API}/admin/users/{me}", json={"is_active": active}).status_code == 200
    assert visitor.get(f"{API}/auth/me").json() is None


def test_seed_needs_demo_mode(monkeypatch):
    from app import cli

    monkeypatch.setattr(get_settings(), "demo_mode", False)
    monkeypatch.setattr("sys.argv", ["solarctl", "seed"])
    with pytest.raises(SystemExit, match="DEMO_MODE"):
        cli.main()
