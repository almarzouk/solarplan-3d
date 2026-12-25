"""Rebuild all demo data: reference tables, 120 synthetic people and 64 calculated designs.

Weather and the result cache survive, so only the first run has to simulate; the nightly reset takes seconds.
"""

from __future__ import annotations

import logging
import random
from datetime import UTC, date, datetime, timedelta
from typing import Any

from solarengine.geometry import box_corners
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import session_scope
from app.core.security import hash_password
from app.models import CatalogItem, Design, PriceList, Project, SetbackRule, Simulation, TariffVersion, User
from app.modules.designer import fill_area
from app.schemas import AreaIn, DesignPayload, FillIn, MeasureIn, ProtocolIn, RequestIn, ScheduleIn, StringIn
from app.services import projects as orders
from app.services import simulations

from . import reference

log = logging.getLogger("seed")
KEEP = {"alembic_version", "weather_datasets", "simulation_cache", "official_buildings", "building_tiles", "geocode_cache"}

FIRST = [
    "Anna",
    "Lukas",
    "Mia",
    "Jonas",
    "Lea",
    "Paul",
    "Emma",
    "Felix",
    "Laura",
    "Maximilian",
    "Sophie",
    "Leon",
    "Marie",
    "Tim",
    "Julia",
    "Niklas",
    "Katharina",
    "Jan",
    "Sarah",
    "Moritz",
    "Lisa",
    "Fabian",
    "Hannah",
    "David",
    "Clara",
    "Simon",
    "Eva",
    "Tobias",
    "Nina",
    "Philipp",
    "Ayşe",
    "Mehmet",
    "Olga",
    "Piotr",
    "Elif",
    "Marco",
    "Ines",
    "Karim",
    "Helga",
    "Werner",
]
LAST = [
    "Albers",
    "Brandt",
    "Claasen",
    "Dietz",
    "Ehlers",
    "Falk",
    "Gerlach",
    "Hartwig",
    "Ihde",
    "Jansen",
    "Kessler",
    "Lohmann",
    "Mertens",
    "Nolte",
    "Oswald",
    "Petersen",
    "Quandt",
    "Reimers",
    "Seidel",
    "Thoma",
    "Ullmann",
    "Vogel",
    "Wendt",
    "Yilmaz",
    "Zander",
    "Berger",
    "Cremer",
    "Dorn",
    "Engel",
    "Fuhrmann",
    "Grothe",
    "Heinen",
    "Kowalski",
    "Lindner",
    "Moser",
    "Neuhaus",
    "Rossi",
    "Sommer",
    "Tietz",
    "Weiland",
]
STREETS = [
    "Musterweg",
    "Beispielstraße",
    "Probeallee",
    "Sonnenhang",
    "Lindenprobe",
    "Modellgasse",
    "Testplatz",
    "Am Probefeld",
    "Mustergarten",
]
# lat, lon, postcode and town, state
PLACES = [
    (50.74, 7.10, "53111 Bonn", "NW"), (49.40, 8.68, "69115 Heidelberg", "BW"), (53.56, 10.00, "20095 Hamburg", "HH"), (52.52, 13.40, "10178 Berlin", "BE"),
    (48.14, 11.58, "80331 München", "BY"), (51.96, 7.62, "48143 Münster", "NW"), (50.12, 8.68, "60311 Frankfurt am Main", "HE"), (51.34, 12.38, "04109 Leipzig", "SN"),
]  # fmt: skip
BUSINESSES = [
    "Tischlerei", "Bäckerei", "Metallbau", "Autohaus", "Logistikhalle", "Arztzentrum", "Druckerei", "Gärtnerei",
    "Getränkemarkt", "Kfz-Werkstatt", "Hofladen", "Lagerhaus", "Bürohaus", "Molkerei", "Schreinerei", "Zeltverleih",
]  # fmt: skip


def reset() -> None:
    with session_scope() as db:
        tables = [t for t in db.scalars(text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")) if t not in KEEP]
        # Without CASCADE, so that it fails instead of emptying a table to keep that points to one of these.
        db.execute(text("TRUNCATE " + ", ".join(f'"{t}"' for t in tables) + " RESTART IDENTITY"))
        add_reference(db)
        people = add_people(db)
        db.commit()
        add_designs(db, people)
        add_orders(db, people)


def add_reference(db: Session) -> None:
    for i, (code, name, data) in enumerate(reference.MODULES):
        db.add(CatalogItem(code=code, kind="module", name=name, data=data, sort=i))
    for i, kw in enumerate(reference.INVERTER_KW):
        db.add(CatalogItem(code=f"WR-{kw}", kind="inverter", name=f"Hybrid-Wechselrichter {kw} kW", data={"ac_kw": kw}, sort=i))
    for i, kwh in enumerate((5, 7.5, 10, 12.5, 15, 20, 30, 50, 75, 100)):
        db.add(
            CatalogItem(
                code=f"BAT-{str(kwh).replace('.', '_')}",
                kind="battery",
                name=f"LFP-Speicher {str(kwh).replace('.', ',')} kWh",
                data={"capacity_kwh": kwh},
                sort=i,
            )
        )
    db.add(PriceList(code="PL-2026-12", valid_from=datetime(2026, 12, 1, tzinfo=UTC).date(), data=reference.PRICES))
    db.add_all(TariffVersion(**t) for t in reference.TARIFFS)
    db.add_all(SetbackRule(**s) for s in reference.SETBACKS)


def add_people(db: Session) -> dict[str, list[User]]:
    s = get_settings()
    rng = random.Random(7)
    private = hash_password(s.seed_private_password) if s.seed_private_password else None
    out: dict[str, list[User]] = {"customer": [], "planner": [], "installer": [], "admin": []}

    def add(email: str, name: str, role: str, **kw: Any) -> User:
        u = User(email=email, name=name, role=role, is_seed=True, **kw)
        db.add(u)
        out[role].append(u)
        return u

    for role, slug, name in (
        ("customer", "kunde", "Demo Kundin"), ("planner", "planung", "Demo Planer"), ("installer", "montage", "Demo Monteur"), ("admin", "admin", "Demo Admin"),
    ):  # fmt: skip
        add(f"demo-{slug}@mertenhof-solar.example", name, role, is_demo=True)
    for role, slug, name in (
        ("customer", "kunde", "Petra Privatkundin"), ("customer", "kunde2", "Konrad Zweitkunde"), ("planner", "planung", "Pia Planerin"),
        ("installer", "montage", "Milan Monteur"), ("admin", "admin", "Alex Verwaltung"),
    ):  # fmt: skip
        add(f"{slug}@mertenhof-solar.example", name, role, password_hash=private)
    seen: set[str] = set()
    while len(seen) < 111:
        first, last = rng.choice(FIRST), rng.choice(LAST)
        email = f"{first}.{last}@kunden.example".lower().replace("ş", "s")
        if email in seen:
            continue
        seen.add(email)
        n = len(seen)
        role = "planner" if n <= 5 else "installer" if n <= 13 else "customer"
        if role != "customer":
            email = email.replace("@kunden", "@mertenhof-solar")
        add(email, f"{first} {last}", role, phone=f"0151 000{rng.randint(1000, 9999)}")
    db.flush()
    return out


def home(rng: random.Random, i: int) -> dict[str, Any]:
    lat, lon, town, state = PLACES[i % len(PLACES)]
    azimuth = rng.choice([180, 180, 165, 195, 150, 210, 135, 225, 90, 270])
    roof = rng.choice(["gable"] * 5 + ["hip"] * 2 + ["mono", "flat"])
    length, width = rng.uniform(9, 13.5), rng.uniform(8, 10.5)
    pitch = {"gable": rng.choice([30, 35, 38, 42, 45]), "hip": rng.choice([25, 30, 35]), "mono": rng.choice([8, 12, 15]), "flat": 0}[roof]
    demand: dict[str, Any] = {"kind": "household", "annual_kwh": rng.choice([2800, 3500, 4000, 4500, 5200, 6000])}
    if rng.random() < 0.35:
        demand["heat_pump"] = {"heat_kwh": rng.choice([9000, 12000, 15000]), "seasonal_cop": rng.choice([3.2, 3.5, 3.9])}
    if rng.random() < 0.4:
        demand["car"] = {"km_per_year": rng.choice([8000, 12000, 15000]), "solar_led": True, "home_by_day": rng.random() < 0.5}
    trees = (
        [
            {
                "id": "T1",
                "x": rng.uniform(-9, 9),
                "y": -width / 2 - rng.uniform(5, 9),
                "height": rng.uniform(6, 11),
                "radius": rng.uniform(1.6, 3),
            }
        ]
        if rng.random() < 0.5
        else []
    )
    boxes = (
        [{"id": "N1", "x": length + rng.uniform(4, 8), "y": rng.uniform(-5, 5), "w": 10, "d": 9, "height": rng.uniform(6, 10), "rot": 0}]
        if rng.random() < 0.6
        else []
    )
    return {
        "segment": "home",
        "location": {"lat": lat, "lon": lon, "label": f"{rng.choice(STREETS)} {rng.randint(1, 90)}, {town}", "state": state},
        "building": {"source": "manual", "footprint": box_corners(0, 0, length, width, 180 - azimuth).round(2).tolist(), "roof": roof, "eave_height": round(rng.uniform(4.2, 6.5), 1), "pitch": pitch, "azimuth": azimuth},
        "trees": trees, "boxes": boxes, "demand": demand, "module_type": rng.choice(["SP-450", "SP-450", "SP-440B"]),
        "battery_kwh": rng.choice([0, 5, 7.5, 10, 10, 12.5, 15]), "price_ct": rng.choice([31, 33, 34.5, 36]),
    }  # fmt: skip


def business(rng: random.Random, i: int) -> dict[str, Any]:
    lat, lon, town, state = PLACES[(i * 3) % len(PLACES)]
    azimuth = rng.choice([180, 170, 200, 150, 215])
    roof = rng.choice(["flat", "flat", "flat", "gable", "mono"])
    length, width = rng.uniform(24, 46), rng.uniform(14, 26)
    return {
        "segment": "business",
        "location": {"lat": lat, "lon": lon, "label": f"Gewerbepark {rng.randint(1, 40)}, {town}", "state": state},
        "building": {"source": "manual", "footprint": box_corners(0, 0, length, width, 180 - azimuth).round(2).tolist(), "roof": roof, "eave_height": round(rng.uniform(5, 9), 1), "pitch": {"flat": 0, "gable": 15, "mono": 7}[roof], "azimuth": azimuth},
        "demand": {"kind": "business", "annual_kwh": rng.choice([25000, 40000, 65000, 90000, 140000]), "hours": {"weekdays": [0, 1, 2, 3, 4, 5] if rng.random() < 0.4 else [0, 1, 2, 3, 4], "start": rng.choice([6, 7, 8]), "end": rng.choice([16, 17, 18, 20]), "base_share": rng.choice([0.15, 0.25, 0.4])}},
        "module_type": "SP-450", "battery_kwh": rng.choice([0, 0, 30, 50, 75]), "price_ct": rng.choice([21, 23, 25]),
    }  # fmt: skip


def with_modules(db: Session, raw: dict[str, Any], rng: random.Random, share: float) -> DesignPayload | None:
    """Fill the best roof faces the way a visitor would, through the same code as the designer."""
    p = DesignPayload.model_validate(raw | {"modules": []})
    from app.services import layouts

    b, _ = layouts.make_building(db, p.building)
    faces = sorted(b.faces, key=lambda f: abs(f.azimuth - 180))
    faces = [f for f in faces if f.is_flat or abs(f.azimuth - 180) <= 100][:2]
    for k, f in enumerate(faces):
        mode = rng.choice(["south", "eastwest"]) if f.is_flat else "flush"
        area = AreaIn(id=f"A{k + 1}", face=f.id, mode=mode)
        got = fill_area(FillIn(design=p, area=area), db)["modules"]
        keep = max(4, int(len(got) * share))
        got = got[: keep - keep % 2 if mode == "eastwest" else keep]
        raw = raw | {"areas": [*raw.get("areas", []), area.model_dump(mode="json")], "modules": [*raw.get("modules", []), *got]}
        p = DesignPayload.model_validate(raw)
        if p.segment == "home" and len(p.modules) >= 26:
            break
    if p.segment == "home":
        p.modules = p.modules[:38]
    return p if p.modules else None


def add_designs(db: Session, people: dict[str, list[User]]) -> None:
    rng = random.Random(2026)
    customers = people["customer"]
    # The demo customer and the first private customer get several designs, everybody else at most one.
    owners = [customers[0]] * 4 + [customers[1]] * 2 + [customers[2]] + customers[3:]
    now = datetime.now(UTC)
    count = 0
    for i in range(80):
        if count >= get_settings().seed_designs:
            break
        is_business = i % 4 == 3
        raw = business(rng, i) if is_business else home(rng, i)
        p = with_modules(db, raw, rng, rng.uniform(0.7, 1.0))
        if p is None:
            continue
        owner = owners[count]
        sim = simulations.enqueue(db, p, owner)
        if sim.status == "queued":
            sim.status = "running"  # keep the worker away; the seeder calculates it here
            sim.started_at = datetime.now(UTC)
            db.commit()
            simulations.execute(db, sim.id)
            db.refresh(sim)
            log.info("seed design %s calculated: %s", count + 1, sim.status)
        if sim.status != "done":
            raise RuntimeError(f"seed simulation failed: {sim.error}")
        name = (
            f"{rng.choice(BUSINESSES)} {owner.name.split()[-1]}"
            if is_business
            else f"{rng.choice(['Einfamilienhaus', 'Wohnhaus', 'Haus', 'Neubau'])} {owner.name.split()[-1]}"
        )
        d = Design(owner_id=owner.id, owner=owner, name=name, segment=p.segment, versions=[])
        db.add(d)
        simulations.save_version(db, d, p, sim, owner)
        d.created_at = d.updated_at = now - timedelta(days=rng.randint(0, 60), hours=rng.randint(0, 20))
        d.versions[0].created_at = d.created_at
        db.commit()
        count += 1
    log.info("seeded %s designs", count)


# How far each order got, in the order of the designs. The demo customer owns the first four designs.
STAGES = [
    "quoted", "commissioned", "accepted", "scheduled", "", "", "requested", "review", "commissioned", "scheduled", "requested", "quoted",
    "registered", "accepted", "declined", "scheduled", "requested", "commissioned", "review", "scheduled", "registered", "cancelled",
    "quoted", "scheduled", "measured", "registered", "review", "scheduled", "quoted", "registered", "requested", "scheduled",
]  # fmt: skip
MESSAGES = [
    "Bitte rufen Sie am liebsten nach 17 Uhr an.", "Wir möchten noch vor dem Sommer starten.", "Der Zählerschrank ist von 1998, passt das?",
    "Ist auch eine Wallbox möglich?", "", "Das Dach wurde 2019 neu gedeckt.",
]  # fmt: skip


def add_orders(db: Session, people: dict[str, list[User]]) -> None:
    """Orders in every state, made by the same functions as real ones while the clock runs from the request to today."""
    rng = random.Random(11)
    real, today = datetime.now(UTC), orders.today()
    planners, installers = people["planner"], people["installer"]
    position = {u.id: i for i, u in enumerate(people["customer"])}
    designs = sorted(db.scalars(select(Design)), key=lambda d: (position[d.owner_id], d.created_at, d.name))
    upcoming = {u.id: today + timedelta(days=1 + i) for i, u in enumerate(installers)}
    past = {u.id: today - timedelta(days=4 + i) for i, u in enumerate(installers)}
    turns = {True: 0, False: 0}

    def at(days: float) -> None:
        orders.clock.set(real - timedelta(days=days))

    for k, (d, stage) in enumerate(zip(designs, STAGES, strict=False)):
        if not stage:
            continue
        built = stage in ("commissioned", "registered")
        ago = rng.randint(1, 5) + rng.random()  # days since the last step
        start = today
        if built or stage == "scheduled":
            # Demo and private installer take turns first, so both always have appointments.
            turn = turns[built]
            installer = installers[turn % 2 if turn < 4 else turn % len(installers)]
            turns[built] += 1
            days = 1 if d.segment == "home" else 2
            if built:
                past[installer.id] -= timedelta(days=days + 1)
                start = past[installer.id]
                ago = (today - start).days - days + 1
            else:
                start = upcoming[installer.id]
                upcoming[installer.id] += timedelta(days=days + 2)
        street, _, rest = d.address.partition(", ")
        postcode, _, town = rest.partition(" ")
        contact = {"phone": f"0151 000{rng.randint(1000, 9999)}", "street": street, "postcode": postcode, "town": town}
        begin = ago + (30 if built else 14 if stage in ("scheduled", "accepted", "quoted", "declined") else 1)
        d.created_at = d.versions[0].created_at = min(d.created_at, real - timedelta(days=begin + 2))
        at(begin)
        p = orders.request(db, d, RequestIn(design_id=d.id, message=rng.choice(MESSAGES), consent=True, **contact), d.owner)
        planner = planners[k % 3]
        at(begin - 0.8)
        if stage == "review":
            orders.take(p, planner)
        if stage in ("measured", "quoted", "scheduled") or built:
            method = rng.choice(["on_site", "drone"])
            orders.measure(db, p, MeasureIn(matches=True, method=method, note="Maße stimmen, Sparrenabstand 70 cm."), planner)
        if stage == "cancelled":
            orders.cancel(db, p, "Wir verschieben den Umbau auf nächstes Jahr.", d.owner)
        if stage in ("quoted", "accepted", "scheduled", "declined") or built:
            at(begin - 2)
            q = orders.send_quote(db, p, "Vielen Dank für Ihre Anfrage. Den Termin stimmen wir nach Ihrer Zusage mit Ihnen ab.", planner)
            at(begin - 6)
            if stage == "declined":
                orders.decline(db, p, q.number, "Wir haben uns für eine kleinere Anlage entschieden.", d.owner)
            elif stage != "quoted":
                orders.accept(db, p, q.number, q.pdf_sha256, d.owner)
        if built or stage == "scheduled":
            at(begin - 8)
            note = "Zufahrt über den Hof. Zählerschrank im Keller links."
            orders.schedule(db, p, ScheduleIn(installer_id=installer.id, starts_on=start, days=days, site_note=note), planner)
        if built:
            at(ago)
            orders.finish(db, p, protocol(q.data, start + timedelta(days=days - 1), d.owner.name, rng), installer)
        if stage == "registered":
            at(max(ago - 2, 0))
            orders.register(db, p, f"SEE9{rng.randint(10**10, 10**11 - 1)}", d.owner)
        p.updated_at = orders.now()
        db.commit()
    orders.clock.set(None)
    log.info("seeded %s orders", db.scalar(select(func.count(Project.id))))


def protocol(q: dict[str, Any], on: date, signed_by: str, rng: random.Random) -> ProtocolIn:
    n = q["module_count"]
    count = max(1, -(-n // 16))
    sizes = [n // count + (i < n % count) for i in range(count)]
    strings = [
        StringIn(name=f"String {i + 1}", modules=m, voc=round(m * rng.uniform(38.6, 39.4), 1), isc=round(rng.uniform(13.4, 13.9), 2), insulation=round(rng.uniform(40, 400), 1), polarity_ok=True)
        for i, m in enumerate(sizes)
    ]  # fmt: skip
    return ProtocolIn(
        commissioned_on=on, strings=strings, connectors=True, earthing=True, rcd=True, labels=True, grid_code=True, instructed=True,
        inverter_serial=f"MH{rng.randint(10**7, 10**8)}", meter_number=f"1EMH00{rng.randint(10**7, 10**8)}", meter_reading=round(rng.uniform(0, 3), 1),
        remarks="", signed_by=signed_by,
    )  # fmt: skip


def check_counts() -> dict[str, int]:
    with session_scope() as db:
        return {m.__tablename__: len(db.scalars(select(m.id)).all()) for m in (User, Design, Simulation)}
