import pytest
from conftest import filled, payload, simulated


def test_config_lists_catalogue_states_and_tariffs(client) -> None:
    c = client.get("/api/v1/designer/config").json()
    assert {i["kind"] for i in c["catalog"]} == {"module", "inverter", "battery"}
    assert len(c["states"]) == 16
    assert any(t["status"] == "pending_approval" for t in c["tariffs"])


def test_geometry_and_usable_area(client) -> None:
    g = client.post("/api/v1/designer/check", json=payload()).json()
    faces = g["building"]["faces"]
    assert [round(f["azimuth"]) for f in faces] in ([180, 0], [0, 180])
    assert all(0 < f["usable_area"] < f["area"] for f in faces)
    assert g["cost"] is None


def test_fill_check_and_price(client) -> None:
    p = filled(client, 20)
    r = client.post("/api/v1/designer/check", json=p).json()
    assert r["violations"] == []
    assert r["kwp"] == pytest.approx(9.0)
    # Hand calculation: 2,400 + 9 x 1,260 + 1,000 + 10 x 400
    assert r["cost"]["total"] == pytest.approx(2400 + 11_340 + 5000)
    assert r["cost"]["vat_basis"] == "zero_rate"


def test_target_fill_stops_early(client) -> None:
    p = payload()
    face = client.post("/api/v1/designer/geometry", json={"building": p["building"]}).json()["faces"][0]["id"]
    r = client.post("/api/v1/designer/fill", json={"design": p, "area": {"id": "A", "face": face}, "target_kwh": 3000}).json()
    assert 5 <= len(r["modules"]) <= 9
    assert r["limited"] is True


def test_backend_refuses_layouts_that_break_rules(client) -> None:
    p = filled(client, 6)
    p["modules"][0]["x"] = 0.1
    r = client.post("/api/v1/simulations", json=p)
    assert r.status_code == 422
    assert r.json()["code"] == "layout_invalid"
    assert r.json()["violations"] == [{"id": p["modules"][0]["id"], "code": "outside"}]


@pytest.mark.parametrize("extra", [{"pv_kwh": 99999}, {"investment": 1}, {"total": 1}])
def test_browser_cannot_send_yields_or_prices(client, extra) -> None:
    assert client.post("/api/v1/simulations", json=filled(client, 4) | extra).status_code == 422


def test_limits(client) -> None:
    p = filled(client, 4)
    many = p | {"modules": [p["modules"][0] | {"id": f"m{i}"} for i in range(401)]}
    assert client.post("/api/v1/simulations", json=many).status_code == 422
    assert client.post("/api/v1/simulations", json=payload()).json()["code"] == "no_modules"
    bad = payload(building=payload()["building"] | {"footprint": [[0, 0], [5, 5], [5, 0], [0, 5]]})
    assert client.post("/api/v1/designer/check", json=bad).json()["code"] == "invalid_footprint"


def test_simulation_result_is_complete_and_traceable(client) -> None:
    s = simulated(client, filled(client, 20))
    r = s["result"]
    assert 850 < r["specific_yield"] < 1150
    assert r["balance_error"] < 0.001
    assert r["autarky"]["low"] < r["autarky"]["mean"] < r["autarky"]["high"]
    assert r["tariff"]["ct_per_kwh"] == 7.0 and r["tariff"]["export_cap"] == 0.5
    assert r["finance_without_tariff"]["total_gain"] < r["finance"]["total_gain"]
    a = r["assumptions"]
    assert a["engine_version"] and a["tariff"] == "EEG2027-2027H1" and a["price_list"] == "PL-2026-12"
    assert len(r["finance"]["rows"]) == 20
    assert set(r["modules"]) == {m["id"] for m in s["input"]["modules"]}


def test_same_design_comes_from_the_cache(client) -> None:
    p = filled(client, 7)
    first = simulated(client, p)
    again = client.post("/api/v1/simulations", json=p).json()
    assert again["status"] == "done" and again["id"] != first["id"]
    assert again["result"] == first["result"]


def test_flat_roof_and_smart_meter(client) -> None:
    flat = {"source": "manual", "footprint": [[-12, -8], [12, -8], [12, 8], [-12, 8]], "roof": "flat", "eave_height": 6, "azimuth": 180}
    p = filled(
        client,
        40,
        {"mode": "eastwest"},
        building=flat,
        segment="business",
        demand={"kind": "business", "annual_kwh": 40000},
        controllable=True,
    )
    assert {m["tilt"] for m in p["modules"]} == {13}
    r = simulated(client, p)["result"]
    assert r["tariff"]["export_cap"] is None
    assert r["cost"]["vat_basis"] == "net_business"
    assert any(line["key"] == "flat_mount" for line in r["cost"]["lines"])


def test_errors_never_leak_internals(client) -> None:
    r = client.get("/api/v1/simulations/00000000-0000-0000-0000-000000000000")
    assert r.status_code == 404
    assert set(r.json()) == {"type", "title", "status", "detail", "code"}
