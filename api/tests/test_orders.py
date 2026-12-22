"""Orders from the request to the registration, and everything that must not be possible on the way."""

import io
import json
from datetime import timedelta

import pytest
from conftest import demo, filled, signed_in, simulated
from pypdf import PdfReader
from sqlalchemy import delete, select, text, update
from sqlalchemy.exc import IntegrityError

from app.core.db import session_scope
from app.models import DesignVersion, PriceList, Project, Quote, User
from app.services import documents, projects, simulations

CONTACT = {
    "phone": "0151 0001234",
    "street": "Musterweg 1",
    "postcode": "53111",
    "town": "Bonn",
    "message": "Bitte nach 17 Uhr.",
    "consent": True,
}
TODAY = projects.today()


@pytest.fixture(autouse=True)
def no_orders_left():
    yield
    with session_scope() as db:
        db.execute(text("TRUNCATE projects, quotes CASCADE"))


def design(c, n: int = 6, **kw) -> str:
    s = simulated(c, filled(c, n, **kw))
    return c.post("/api/v1/designs", json={"simulation_id": s["id"], "name": "Mein Haus"}).json()["id"]


def requested(c, **kw) -> dict:
    r = c.post("/api/v1/projects", json={"design_id": design(c, **kw), **CONTACT})
    assert r.status_code == 201, r.text
    return r.json()


def post(c, p: dict | str, path: str, body: dict | None = None, status: int = 200) -> dict:
    pid = p if isinstance(p, str) else p["id"]
    r = c.post(f"/api/v1/projects/{pid}/{path}", json=body or {})
    assert r.status_code == status, r.text
    return r.json()


def measure(c, p, matches: bool = True, status: int = 200) -> dict:
    return post(c, p, "measurement", {"matches": matches, "method": "on_site", "note": "Geheime Notiz"}, status)


def accept(c, p, status: int = 200) -> dict:
    q = c.get(f"/api/v1/projects/{p['id']}").json()["quotes"][-1]
    return post(c, p, f"quotes/{q['number']}/accept", {"pdf_sha256": q["pdf_sha256"], "confirm": True}, status)


def installer_id(c, name: str = "Milan Monteur") -> str:
    return next(i["id"] for i in c.get("/api/v1/projects/installers").json() if i["name"] == name)


def schedule(c, p, status: int = 200, name: str = "Milan Monteur", start=TODAY, days: int = 1) -> dict:
    body = {"installer_id": installer_id(c, name), "starts_on": str(start), "days": days, "site_note": "Leiter mitbringen"}
    return post(c, p, "schedule", body, status)


def protocol(n: int = 6, **kw) -> dict:
    return {
        "commissioned_on": str(TODAY), "strings": [{"name": "String 1", "modules": n, "voc": 234.5, "isc": 13.7, "insulation": 120, "polarity_ok": True}],
        "connectors": True, "earthing": True, "rcd": True, "labels": True, "grid_code": True, "instructed": True,
        "inverter_serial": "MH1234567", "meter_number": "1EMH0012345", "meter_reading": 0.4, "remarks": "", "signed_by": "Petra Privatkundin",
    } | kw  # fmt: skip


def scheduled() -> tuple[dict, object, object, object]:
    customer, planner, installer = signed_in("kunde"), signed_in("planung"), signed_in("montage")
    p = requested(customer)
    measure(planner, p)
    post(planner, p, "quotes", status=201)
    accept(customer, p)
    return schedule(planner, p), customer, planner, installer


def test_whole_order() -> None:
    p, customer, planner, installer = scheduled()
    assert p["status"] == "scheduled" and p["planner"] == "Pia Planerin"
    jobs = installer.get("/api/v1/jobs").json()
    assert [j["code"] for j in jobs] == [p["code"]]
    r = installer.post(f"/api/v1/jobs/{p['id']}/protocol", json=protocol())
    assert r.status_code == 201, r.text
    got = customer.get(f"/api/v1/projects/{p['id']}").json()
    assert got["status"] == "commissioned" and got["registration_due"] == str(projects.add_month(TODAY))
    pdf = customer.get(f"/api/v1/projects/{p['id']}/protocol.pdf")
    words = PdfReader(io.BytesIO(pdf.content)).pages[0].extract_text()
    assert pdf.headers["content-type"] == "application/pdf" and "MH1234567" in words and "234,5" in words
    assert installer.get(f"/api/v1/jobs/{p['id']}/protocol.pdf").content == pdf.content
    ics = customer.get(f"/api/v1/projects/{p['id']}/registration.ics").text
    assert f"DTSTART;VALUE=DATE:{projects.add_month(TODAY):%Y%m%d}" in ics and ics.count("BEGIN:VALARM") == 2
    assert planner.get("/api/v1/admin/overview").json()["projects"] == {"commissioned": 1}
    post(customer, p, "registration", {"number": "falsch"}, 422)
    assert post(customer, p, "registration", {"number": "SEE912345678901"})["registered_at"]
    assert installer.post(f"/api/v1/jobs/{p['id']}/protocol", json=protocol()).json()["code"] == "wrong_state"


def test_quote_shows_the_same_figures_as_the_page() -> None:
    customer, planner = signed_in("kunde"), signed_in("planung")
    p = requested(customer)
    q = post(planner, p, "quotes", {"note": "Gern geschehen #panic() $x$ *fett*"}, 201)["quotes"][0]
    result = customer.get(f"/api/v1/projects/{p['id']}/design").json()["result"]
    assert q["data"]["cost"]["total"] == result["cost"]["total"] and q["data"]["cost"]["vat_rate"] == 0
    r = customer.get(f"/api/v1/projects/{p['id']}/quotes/1/pdf")
    words = " ".join(page.extract_text() for page in PdfReader(io.BytesIO(r.content)).pages)
    assert documents.de_num(q["data"]["cost"]["total"], 2) in words and q["data"]["number"] in words and "Widerrufsrecht" in words
    assert "#panic() $x$ *fett*" in words, "text of people is printed as it is, never run as markup"


def test_no_date_before_the_roof_is_confirmed() -> None:
    customer, planner = signed_in("kunde"), signed_in("planung")
    p = requested(customer)
    assert schedule(planner, p, 409)["code"] == "wrong_state"
    post(planner, p, "quotes", status=201)
    assert schedule(planner, p, 409)["code"] == "wrong_state"
    accept(customer, p)
    assert schedule(planner, p, 409)["code"] == "not_measured"
    measure(planner, p)
    assert schedule(planner, p, 422, start=TODAY - timedelta(days=1))["code"] == "date_in_past"
    assert schedule(planner, p)["status"] == "scheduled"


def test_deviation_after_acceptance_needs_a_new_quote_and_keeps_the_old_one() -> None:
    customer, planner = signed_in("kunde"), signed_in("planung")
    p = requested(customer)
    post(planner, p, "quotes", status=201)
    accept(customer, p)
    before = customer.get(f"/api/v1/projects/{p['id']}").json()["quotes"][0]
    sim = simulated(planner, filled(planner, 4, battery_kwh=5))
    assert post(planner, p, "versions", {"simulation_id": sim["id"], "name": "x"}, 409)["code"] == "wrong_state"
    measure(planner, p, matches=False)
    assert post(planner, p, "quotes", status=409)["code"] == "roof_deviates"
    building = filled(planner, 1)["building"] | {"pitch": 41}
    sim = simulated(planner, filled(planner, 4, building=building))
    post(planner, p, "versions", {"simulation_id": sim["id"], "name": "x", "note": "Neigung 41 Grad"}, 201)
    measure(planner, p)
    post(planner, p, "quotes", status=201)
    now = customer.get(f"/api/v1/projects/{p['id']}").json()
    assert [q["status"] for q in now["quotes"]] == ["accepted", "sent"] and now["quotes"][0] == before
    # Refusing the change leaves the contract as it was, but the confirmed roof is another one now.
    declined = post(customer, p, "quotes/2/decline", {"reason": "zu teuer"})
    assert declined["status"] == "accepted" and not declined["roof_confirmed"]
    assert schedule(planner, p, 409)["code"] == "not_measured"


def test_change_accepted_replaces_the_contract() -> None:
    customer, planner = signed_in("kunde"), signed_in("planung")
    p = requested(customer)
    post(planner, p, "quotes", status=201)
    accept(customer, p)
    measure(planner, p, matches=False)
    building = filled(planner, 1)["building"] | {"pitch": 41}
    sim = simulated(planner, filled(planner, 4, building=building))
    post(planner, p, "versions", {"simulation_id": sim["id"], "name": "x"}, 201)
    measure(planner, p)
    post(planner, p, "quotes", status=201)
    now = accept(customer, p)
    assert [q["status"] for q in now["quotes"]] == ["replaced", "accepted"]
    assert schedule(planner, p)["status"] == "scheduled"


def test_accepted_rows_are_frozen_in_the_database() -> None:
    p, *_ = scheduled()
    with session_scope() as db:
        version = db.scalar(select(Quote.design_version_id).where(Quote.project_id == p["id"]))
        sim = db.get(DesignVersion, version).simulation_id
    for sql, key in (
        ("UPDATE quotes SET data = '{}' WHERE project_id = :id", p["id"]),
        ("UPDATE quotes SET pdf = 'x' WHERE project_id = :id", p["id"]),
        ("UPDATE design_versions SET payload = '{}' WHERE id = :id", version),
        ("UPDATE simulations SET result = '{}' WHERE id = :id", sim),
        ("DELETE FROM design_versions WHERE id = :id", version),
    ):
        with pytest.raises(IntegrityError), session_scope() as db:
            db.execute(text(sql), {"id": key})


def test_contract_is_not_deleted_by_accident() -> None:
    p, *_ = scheduled()
    with pytest.raises(IntegrityError, match="frozen row"), session_scope() as db:
        db.execute(delete(Project).where(Project.id == p["id"]))
    with session_scope() as db:
        db.execute(text("SET LOCAL app.purge = 'on'"))
        db.execute(delete(Project).where(Project.id == p["id"]))
    with session_scope() as db:
        assert db.get(Project, p["id"]) is None


def test_customer_must_accept_exactly_the_open_quote() -> None:
    customer, planner = signed_in("kunde"), signed_in("planung")
    p = requested(customer)
    old = post(planner, p, "quotes", status=201)["quotes"][0]
    new = post(planner, p, "quotes", {"note": "Neu"}, 201)["quotes"][1]
    body = {"pdf_sha256": old["pdf_sha256"], "confirm": True}
    assert post(customer, p, "quotes/1/accept", body, 409)["code"] == "quote_not_open"
    assert post(customer, p, "quotes/2/accept", body, 409)["code"] == "quote_changed"
    post(customer, p, "quotes/2/accept", {"pdf_sha256": new["pdf_sha256"], "confirm": False}, 422)
    post(customer, p, "quotes/2/accept", {"pdf_sha256": new["pdf_sha256"], "confirm": True, "total": 1}, 422)
    assert customer.post(f"/api/v1/projects/{p['id']}/quotes/9/accept", json=body).status_code == 404
    token = projects.clock.set(projects.now() + timedelta(days=31))
    try:
        with session_scope() as db, pytest.raises(Exception, match="abgelaufen"):
            projects.accept(
                db,
                projects.lock(db, p["id"]),
                2,
                new["pdf_sha256"],
                db.scalar(select(User).where(User.id == projects.lock(db, p["id"]).customer_id)),
            )
    finally:
        projects.clock.reset(token)


def test_other_people_cannot_reach_an_order(client) -> None:
    p, customer, planner, _ = scheduled()
    other, base = signed_in("kunde2"), f"/api/v1/projects/{p['id']}"
    reads = ["", "/design", "/quotes/1/pdf", "/protocol.pdf", "/registration.ics"]
    writes = [
        ("/quotes/1/accept", {"pdf_sha256": "0" * 64, "confirm": True}), ("/quotes/1/decline", {}), ("/cancel", {}), ("/registration", {}),
    ]  # fmt: skip
    staff_only = [
        ("/versions", {"simulation_id": p["id"], "name": "x"}), ("/measurement", {"matches": True, "method": "plans"}), ("/quotes", {}),
        ("/schedule", {"installer_id": p["id"], "starts_on": str(TODAY)}),
    ]  # fmt: skip
    for path in reads:
        assert other.get(base + path).status_code == 404, path
        assert client.get(base + path).status_code == 401, path
    for path, body in writes:
        assert other.post(base + path, json=body).status_code == 404, path
    for path, body in staff_only:
        for c in (customer, other, signed_in("montage")):
            assert c.post(base + path, json=body).status_code == 403, path
    # Staff cannot accept in the customer's name, and nobody can order somebody else's design.
    assert planner.post(base + "/quotes/1/accept", json={"pdf_sha256": "0" * 64, "confirm": True}).status_code == 403
    assert other.post("/api/v1/projects", json={"design_id": p["design_id"], **CONTACT}).status_code == 404
    assert other.get("/api/v1/projects").json()["total"] == 0
    assert customer.get("/api/v1/projects/installers").status_code == 403


def test_customer_does_not_see_internal_notes() -> None:
    p, customer, planner, _ = scheduled()
    mine = customer.get(f"/api/v1/projects/{p['id']}")
    assert "Geheime Notiz" not in mine.text and "Leiter mitbringen" not in mine.text and mine.json()["installer_id"] is None
    assert "Geheime Notiz" in planner.get(f"/api/v1/projects/{p['id']}").text


def keys(value) -> set[str]:
    if isinstance(value, dict):
        return set(value) | {k for v in value.values() for k in keys(v)}
    return {k for v in value for k in keys(v)} if isinstance(value, list) else set()


def test_installer_sees_own_jobs_only_and_never_a_price() -> None:
    p, customer, planner, installer = scheduled()
    total = customer.get(f"/api/v1/projects/{p['id']}").json()["quotes"][0]["data"]["cost"]
    job = installer.get(f"/api/v1/jobs/{p['id']}")
    assert job.status_code == 200 and job.json()["module_count"] == 6
    seen = [job, installer.get("/api/v1/jobs"), installer.get(f"/api/v1/jobs/{p['id']}/plan.svg")]
    for r in seen:
        assert r.status_code == 200
        for number in (total["net"], total["total"], *(line["net"] for line in total["lines"])):
            assert json.dumps(number) not in r.text
    names = keys(job.json()) | keys(seen[1].json())
    assert not names & {
        "cost",
        "total",
        "net",
        "vat",
        "price_ct",
        "lines",
        "price_list",
        "quotes",
        "figures",
        "payback_years",
        "tariff",
        "data",
        "email",
    }
    sim = customer.get(f"/api/v1/projects/{p['id']}/design").json()["simulation_id"]
    for path in (
        f"projects/{p['id']}", f"projects/{p['id']}/design", f"projects/{p['id']}/quotes/1/pdf", f"designs/{p['design_id']}", f"simulations/{sim}",
    ):  # fmt: skip
        assert installer.get(f"/api/v1/{path}").status_code == 404, path
    assert installer.get("/api/v1/projects").status_code == 403
    colleague = demo("installer")
    assert colleague.get("/api/v1/jobs").json() == []
    for path in ("", "/plan.svg", "/protocol.pdf"):
        assert colleague.get(f"/api/v1/jobs/{p['id']}{path}").status_code == 404
    assert customer.get("/api/v1/jobs").status_code == 403 and planner.get("/api/v1/jobs").status_code == 403


def test_installer_cannot_be_in_two_places() -> None:
    p, customer, planner, _ = scheduled()
    second = requested(customer)
    measure(planner, second)
    post(planner, second, "quotes", status=201)
    accept(customer, second)
    assert schedule(planner, second, 409)["code"] == "installer_busy"
    assert schedule(planner, p, start=TODAY + timedelta(days=1), days=2)["ends_on"] == str(TODAY + timedelta(days=2))
    assert schedule(planner, second)["status"] == "scheduled"
    assert post(planner, second, "schedule", {"installer_id": second["design_id"], "starts_on": str(TODAY)}, 404)["code"] == "not_found"


@pytest.mark.parametrize(
    ("change", "code"),
    [
        ({"commissioned_on": str(TODAY + timedelta(days=1))}, "bad_commissioning_date"),
        ({"commissioned_on": str(TODAY - timedelta(days=1))}, "bad_commissioning_date"),
        ({"strings": protocol(5)["strings"]}, "module_count_mismatch"),
        ({"strings": []}, "validation_failed"),
        ({"strings": [protocol()["strings"][0] | {"insulation": 0.4}]}, "validation_failed"),
        ({"strings": [protocol()["strings"][0] | {"polarity_ok": False}]}, "validation_failed"),
        ({"earthing": False}, "validation_failed"),
        ({"signed_by": " "}, "validation_failed"),
    ],
)
def test_incomplete_protocol_is_refused(change, code) -> None:
    with session_scope() as db:
        assert db.scalar(select(Project.id)) is None
    p, *_, installer = scheduled()
    r = installer.post(f"/api/v1/jobs/{p['id']}/protocol", json=protocol() | change)
    assert r.json()["code"] == code


def test_design_is_locked_while_an_order_runs() -> None:
    c = signed_in("kunde")
    p = requested(c)
    sim = simulated(c, filled(c, 3))
    d = f"/api/v1/designs/{p['design_id']}"
    assert c.post(f"{d}/versions", json={"simulation_id": sim["id"], "name": "x"}).json()["code"] == "design_in_order"
    assert c.delete(d).json()["code"] == "design_in_use"
    assert c.post("/api/v1/projects", json={"design_id": p["design_id"], **CONTACT}).json()["code"] == "already_requested"
    post(c, p, "cancel", {"reason": "doch nicht"})
    assert c.delete(d).status_code == 204
    assert c.get(f"/api/v1/projects/{p['id']}").status_code == 404


def test_contract_is_kept_when_design_or_account_should_go(client) -> None:
    body = {"email": "vertrag@kunden.example", "name": "Vera Vertrag", "password": "ein-langes-passwort"}
    assert client.post("/api/v1/auth/register", json=body).status_code == 201
    planner = signed_in("planung")
    p = requested(client)
    post(planner, p, "quotes", status=201)
    accept(client, p)
    assert post(client, p, "cancel", status=409)["code"] == "wrong_state"
    gone = {"password": body["password"]}
    assert client.post("/api/v1/auth/delete-account", json=gone).json()["code"] == "design_in_use"
    post(planner, p, "cancel", {"reason": "Widerruf"})
    assert client.post("/api/v1/auth/delete-account", json=gone).json()["code"] == "contract_on_file"
    assert client.delete(f"/api/v1/designs/{p['design_id']}").json()["code"] == "contract_on_file"
    with session_scope() as db:
        db.execute(update(Project).values(closed_at=projects.now() - timedelta(days=200)))
    with session_scope() as db:
        simulations.cleanup(db)
        assert db.scalar(select(Project.id)) is not None


def test_account_without_contract_goes_with_its_requests(client) -> None:
    body = {"email": "weg@kunden.example", "name": "Willi Weg", "password": "ein-langes-passwort"}
    client.post("/api/v1/auth/register", json=body)
    p = requested(client)
    post(client, p, "cancel")
    assert client.post("/api/v1/auth/delete-account", json={"password": body["password"]}).status_code == 204
    with session_scope() as db:
        assert db.scalar(select(Project.id)) is None


def test_old_closed_requests_are_deleted() -> None:
    c = signed_in("kunde")
    p = requested(c)
    post(c, p, "cancel")
    with session_scope() as db:
        db.execute(update(Project).values(closed_at=projects.now() - timedelta(days=181)))
    with session_scope() as db:
        simulations.cleanup(db)
    assert c.get(f"/api/v1/projects/{p['id']}").status_code == 404


def test_new_price_list_asks_for_a_new_calculation() -> None:
    customer, planner = signed_in("kunde"), signed_in("planung")
    p = requested(customer)
    with session_scope() as db:
        old = projects.pricing.active_price_list(db)
        db.add(PriceList(code="PL-NEU", valid_from=TODAY, data=old.data))
    try:
        assert post(planner, p, "quotes", status=409)["code"] == "prices_changed"
    finally:
        with session_scope() as db:
            db.execute(text("DELETE FROM price_lists WHERE code = 'PL-NEU'"))


@pytest.mark.parametrize("role", ["customer", "planner", "installer", "admin"])
def test_demo_accounts_cannot_change_orders(role) -> None:
    p, *_ = scheduled()
    c = demo(role)
    for path, body in (
        ("projects", {"design_id": p["design_id"], **CONTACT}), (f"projects/{p['id']}/quotes", {}), (f"projects/{p['id']}/cancel", {}),
        (f"projects/{p['id']}/quotes/1/accept", {}), (f"projects/{p['id']}/schedule", {}), (f"jobs/{p['id']}/protocol", protocol()),
    ):  # fmt: skip
        assert c.post(f"/api/v1/{path}", json=body).json()["code"] == "demo_read_only", path


def test_month_end() -> None:
    from datetime import date

    assert projects.add_month(date(2027, 1, 31)) == date(2027, 2, 28)
    assert projects.add_month(date(2026, 12, 22)) == date(2027, 1, 22)


def test_vat_on_quotes() -> None:
    cost = {"net": 1000.0, "lines": []}
    assert projects.pricing.for_quote(cost, 30.0)["total"] == 1000.0
    assert projects.pricing.for_quote(cost, 30.1)["total"] == 1190.0


def test_too_many_open_requests() -> None:
    c = signed_in("kunde")
    ids = [design(c, 3) for _ in range(6)]
    codes = [c.post("/api/v1/projects", json={"design_id": d, **CONTACT}).status_code for d in ids]
    assert codes == [201] * 5 + [409]
