"""Who may see and change what. Everything here is enforced by the API, not by hidden buttons."""

from datetime import UTC, datetime, timedelta

import pytest
from conftest import demo, filled, payload, signed_in, simulated
from sqlalchemy import select

from app.core.db import session_scope
from app.models import DesignVersion, Simulation
from app.services import simulations


def saved(c, n: int = 5) -> str:
    s = simulated(c, filled(c, n))
    r = c.post("/api/v1/designs", json={"simulation_id": s["id"], "name": "Mein Haus"})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_customer_cannot_open_a_foreign_design() -> None:
    mine, other = signed_in("kunde"), signed_in("kunde2")
    d = saved(mine)
    assert mine.get(f"/api/v1/designs/{d}").status_code == 200
    sim = mine.get(f"/api/v1/designs/{d}").json()["current"]["simulation_id"]
    assert mine.get(f"/api/v1/designs/{d}/plan.svg").text.count("<polygon") == 2 + 5  # two roof areas and the modules
    for path in (f"/api/v1/designs/{d}", f"/api/v1/designs/{d}/plan.svg", f"/api/v1/designs/{d}/versions/1", f"/api/v1/simulations/{sim}"):
        assert other.get(path).status_code == 404
    assert other.delete(f"/api/v1/designs/{d}").status_code == 404
    assert other.patch(f"/api/v1/designs/{d}", json={"name": "x"}).status_code == 404
    assert d not in [i["id"] for i in other.get("/api/v1/designs").json()["items"]]
    assert signed_in("planung").get(f"/api/v1/designs/{d}").status_code == 200


def test_anonymous_and_installer_see_no_designs(client) -> None:
    assert client.get("/api/v1/designs").status_code == 401
    assert signed_in("montage").get("/api/v1/designs").status_code == 403
    d = saved(signed_in("kunde"))
    for path in (f"/api/v1/designs/{d}", f"/api/v1/designs/{d}/plan.svg"):
        assert signed_in("montage").get(path).status_code == 404
        assert client.get(path).status_code == 401


@pytest.mark.parametrize("role", ["customer", "planner", "installer", "admin"])
def test_demo_accounts_are_read_only_but_may_calculate(role) -> None:
    c = demo(role)
    s = simulated(c, filled(c, 5))
    for method, path, body in (
        ("post", "/api/v1/designs", {"simulation_id": s["id"], "name": "x"}),
        ("patch", "/api/v1/admin/tariffs/EEG2027-2027H1", {"status": "in_force"}),
        ("post", "/api/v1/admin/users", {}),
        ("put", "/api/v1/admin/setbacks/NW", {}),
        ("post", "/api/v1/auth/delete-account", {"password": "x"}),
    ):
        r = c.request(method, path, json=body)
        assert (r.status_code, r.json()["code"]) == (403, "demo_read_only"), path
    with session_scope() as db:
        sim = db.get(Simulation, s["id"])
        assert sim is not None and sim.owner_id is None and sim.expires_at is not None


def test_admin_area_by_role() -> None:
    customer, planner, admin = signed_in("kunde"), signed_in("planung"), signed_in("admin")
    for path in ("overview", "catalog", "tariffs", "setbacks"):
        assert customer.get(f"/api/v1/admin/{path}").status_code == 403
        assert planner.get(f"/api/v1/admin/{path}").status_code == 200
    for path in ("users", "audit"):
        assert planner.get(f"/api/v1/admin/{path}").status_code == 403
        assert admin.get(f"/api/v1/admin/{path}").status_code == 200
    assert planner.patch("/api/v1/admin/tariffs/EEG2027-2027H1", json={"status": "in_force"}).status_code == 403


def test_versions_are_added_never_changed() -> None:
    c = signed_in("kunde")
    d = saved(c, 6)
    before = c.get(f"/api/v1/designs/{d}/versions/1").json()
    s = simulated(c, filled(c, 9))
    assert c.post(f"/api/v1/designs/{d}/versions", json={"simulation_id": s["id"], "name": "Neu"}).json()["version"] == 2
    assert c.get(f"/api/v1/designs/{d}/versions/1").json() == before
    # Saving the same result twice must not tie two designs to one row.
    assert c.post("/api/v1/designs", json={"simulation_id": s["id"], "name": "Kopie"}).status_code == 201
    with session_scope() as db:
        ids = list(db.scalars(select(DesignVersion.simulation_id)))
        assert len(ids) == len(set(ids))


def test_unsaved_results_expire_saved_ones_stay(client) -> None:
    loose = simulated(client, filled(client, 3))["id"]
    c = signed_in("kunde")
    d = saved(c, 3)
    with session_scope() as db:
        for s in db.scalars(select(Simulation).where(Simulation.expires_at.is_not(None))):
            s.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    with session_scope() as db:
        assert simulations.cleanup(db) >= 1
    assert client.get(f"/api/v1/simulations/{loose}").status_code == 404
    assert c.get(f"/api/v1/designs/{d}").status_code == 200


def test_register_login_logout_and_delete_account(client) -> None:
    body = {"email": "neu@kunden.example", "name": "Nora Neu", "password": "ein-langes-passwort"}
    assert client.post("/api/v1/auth/register", json=body | {"password": "kurz"}).status_code == 422
    assert client.post("/api/v1/auth/register", json=body).json()["role"] == "customer"
    assert client.post("/api/v1/auth/register", json=body).json()["code"] == "email_taken"
    d = saved(client, 3)
    assert client.post("/api/v1/auth/logout").status_code == 204
    assert client.get("/api/v1/auth/me").json() is None
    assert client.post("/api/v1/auth/login", json={"email": body["email"], "password": "falsch"}).status_code == 401
    client.post("/api/v1/auth/login", json=body)
    assert client.post("/api/v1/auth/delete-account", json={"password": "falsch"}).status_code == 401
    assert client.post("/api/v1/auth/delete-account", json={"password": body["password"]}).status_code == 204
    assert signed_in("planung").get(f"/api/v1/designs/{d}").status_code == 404


def test_role_cannot_be_chosen_at_registration(client) -> None:
    r = client.post(
        "/api/v1/auth/register", json={"email": "a@b.example", "name": "Ada", "password": "ein-langes-passwort", "role": "admin"}
    )
    assert r.json()["role"] == "customer"


def test_foreign_origin_and_rate_limit(client, monkeypatch) -> None:
    r = client.post("/api/v1/auth/logout", headers={"origin": "https://evil.example"})
    assert r.json()["code"] == "bad_origin"
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "simulations_per_hour", 2)
    p = filled(client, 3)
    codes = [client.post("/api/v1/simulations", json=p).status_code for _ in range(3)]
    assert codes == [202, 202, 429]


def test_admin_adds_price_list_and_tariff_and_results_name_them() -> None:
    admin = signed_in("admin")
    prices = {
        "code": "PL-TEST", "valid_from": "2020-01-01", "base_eur": 1, "pv_tiers": [[10, 1000], [100, 900]], "flat_mount_per_kwp": 0,
        "battery_base": 0, "battery_per_kwh": 1, "inverter_replacement_base": 0, "inverter_replacement_per_kw": 1,
    }  # fmt: skip
    assert admin.post("/api/v1/admin/price-lists", json=prices | {"pv_tiers": [[10, 1000]]}).status_code == 422
    assert admin.post("/api/v1/admin/price-lists", json=prices).status_code == 201
    tariff = {
        "code": "T-X",
        "name": "Test",
        "valid_from": "2031-01-01",
        "valid_to": "2031-12-31",
        "status": "unverified",
        "source_url": "https://example.org",
    }
    assert admin.post("/api/v1/admin/tariffs", json=tariff | {"rules": {"segments": [{"kind": "fixed"}]}}).status_code == 422
    good = {"segments": [{"below_kw": 1000, "kind": "fixed", "ct": 5, "cap": None}]}
    assert admin.post("/api/v1/admin/tariffs", json=tariff | {"rules": good}).status_code == 201
    r = simulated(admin, filled(admin, 4) | {"commissioning": "2031-05-01"})["result"]
    assert r["tariff"]["code"] == "T-X" and r["tariff"]["ct_per_kwh"] == 5
    assert (
        admin.post("/api/v1/simulations", json=payload() | {"modules": filled(admin, 2)["modules"], "commissioning": "2035-01-01"}).json()[
            "code"
        ]
        == "no_tariff"
    )
