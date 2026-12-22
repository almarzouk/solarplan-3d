"""Order rules: who may do what in which state. Routes and the seeder both go through these functions."""

from __future__ import annotations

import calendar
import hashlib
import uuid
from contextvars import ContextVar
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.audit import audit
from app.core.errors import AppError, conflict, not_found
from app.models import CatalogItem, Design, DesignVersion, MeterUpload, Project, Quote, Simulation, User
from app.schemas import DesignPayload, MeasureIn, ProtocolIn, RequestIn, ScheduleIn

from . import documents, layouts, pricing, simulations

BERLIN = ZoneInfo("Europe/Berlin")
BEFORE_CONTRACT = ("requested", "review", "quoted")
RUNNING = (*BEFORE_CONTRACT, "accepted", "scheduled")
CLOSED = ("declined", "cancelled")
VALID_DAYS = 30
MAX_RUNNING = 5
CHECKS = ("connectors", "earthing", "rcd", "labels", "grid_code", "instructed")


clock: ContextVar[datetime | None] = ContextVar("clock", default=None)  # set by the seeder only, to write a plausible past


def now() -> datetime:
    return clock.get() or datetime.now(UTC)


def today() -> date:
    return now().astimezone(BERLIN).date()


def add_month(d: date) -> date:
    """Same day of the next month, or its last day (section 5 MaStRV: one month after commissioning)."""
    y, m = (d.year + 1, 1) if d.month == 12 else (d.year, d.month + 1)
    return date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


def lock(db: Session, project_id: uuid.UUID) -> Project:
    """Every change of an order holds its row, so two people cannot act on the same state."""
    p = db.scalar(select(Project).where(Project.id == project_id).with_for_update().execution_options(populate_existing=True))
    if p is None:
        raise not_found("Vorgang")
    return p


def expect(p: Project, *states: str) -> None:
    if p.status not in states:
        raise conflict("wrong_state", "Das ist im aktuellen Stand des Vorgangs nicht möglich. Bitte laden Sie die Seite neu.")


def roof_key(payload: dict[str, Any]) -> str:
    """The measured part of a design. A different battery needs no new measurement, a different roof does."""
    b = DesignPayload.model_validate(payload)
    return simulations.content_hash([b.building.model_dump(mode="json"), [o.model_dump(mode="json") for o in b.roof_obstacles]])


def current_version(p: Project) -> DesignVersion:
    return next(v for v in p.design.versions if v.number == p.design.current_version)


def accepted_quote(p: Project) -> Quote | None:
    return next((q for q in p.quotes if q.status == "accepted"), None)


def is_measured(p: Project) -> bool:
    """The planner confirmed exactly the roof that the customer accepted."""
    q = accepted_quote(p)
    return bool(q and p.measured and p.measured["matches"] and p.measured["roof"] == roof_key(q.version.payload))


def open_project(db: Session, design_id: uuid.UUID) -> Project | None:
    return db.scalar(select(Project).where(Project.design_id == design_id, Project.status.not_in(CLOSED)))


def take(p: Project, user: User) -> None:
    if p.planner_id is None:
        p.planner_id, p.planner = user.id, user
    if p.status == "requested":
        p.status = "review"


def request(db: Session, design: Design, body: RequestIn, user: User) -> Project:
    db.scalar(select(User.id).where(User.id == user.id).with_for_update())  # the limits below count per customer
    if open_project(db, design.id):
        raise conflict("already_requested", "Für diesen Entwurf läuft schon ein Vorgang.")
    running = db.scalar(select(func.count()).where(Project.customer_id == user.id, Project.status.in_(RUNNING))) or 0
    if running >= MAX_RUNNING:
        raise conflict("too_many_requests_open", "Es laufen schon mehrere Anfragen. Bitte warten Sie auf unser Angebot.")
    p = Project(customer=user, design=design, quotes=[], created_at=now(), **body.model_dump(exclude={"design_id", "consent"}))
    db.add(p)
    db.flush()
    # The planner has to repeat the calculation, so the meter file stays until the order is worked on.
    meter_id = current_version(p).payload["demand"].get("meter_id")
    meter = db.get(MeterUpload, uuid.UUID(meter_id)) if meter_id else None
    if meter and meter.owner_id == user.id:
        meter.expires_at = max(meter.expires_at, datetime.now(UTC) + timedelta(days=90))
    audit(db, user, "request", "project", p.id)
    return p


def add_version(db: Session, p: Project, sim: Simulation, note: str, user: User) -> DesignVersion:
    """The planner's correction becomes a new version of the customer's design."""
    expect(p, *BEFORE_CONTRACT)
    take(p, user)
    v = simulations.save_version(db, p.design, DesignPayload.model_validate(sim.input), sim, user, note)
    if p.status == "quoted":
        p.status = "review"
        replace_open(p)
    db.flush()
    audit(db, user, "add_version", "project", p.id, number=v.number)
    return v


def replace_open(p: Project) -> None:
    for q in p.quotes:
        if q.status == "sent":
            q.status = "replaced"


def measure(db: Session, p: Project, body: MeasureIn, user: User) -> None:
    """Confirm the roof, or report a deviation. After acceptance a deviation needs a new quote; the old one stays as it is."""
    expect(p, *BEFORE_CONTRACT, "accepted")
    q = accepted_quote(p) if p.status == "accepted" else None
    v = q.version if q else current_version(p)
    take(p, user)
    p.measured = {
        "matches": body.matches, "method": body.method, "note": body.note, "roof": roof_key(v.payload), "version": v.number,
        "by": user.name, "at": now().isoformat(),
    }  # fmt: skip
    if not body.matches:
        p.status = "review"
        replace_open(p)
    audit(db, user, "measure", "project", p.id, matches=body.matches, version=v.number)


def send_quote(db: Session, p: Project, note: str, user: User) -> Quote:
    expect(p, "requested", "review", "quoted")
    take(p, user)
    v = current_version(p)
    sim, r = v.simulation, v.simulation.result
    assert r is not None
    if p.measured and not p.measured["matches"] and p.measured["roof"] == roof_key(v.payload):
        raise conflict("roof_deviates", "Das Aufmaß weicht ab. Bitte speichern Sie zuerst eine korrigierte Version.")
    if sim.price_list_id != pricing.active_price_list(db).id:
        raise conflict("prices_changed", "Seit dieser Berechnung gilt eine neue Preisliste. Bitte rechnen Sie den Entwurf neu.")
    on = today()
    number = len(p.quotes) + 1
    module = db.scalar(select(CatalogItem).where(CatalogItem.code == v.payload["module_type"]))
    assert module is not None
    data = {
        "number": f"A-{p.created_at.year}-{p.seq:04d}-{number}", "date": on.isoformat(), "valid_until": (on + timedelta(days=VALID_DAYS)).isoformat(),
        "customer": {"name": p.customer.name, "email": p.customer.email, "phone": p.phone},
        "site": {"street": p.street, "postcode": p.postcode, "town": p.town},
        "segment": v.payload["segment"], "planner": user.name, "note": note, "design_version": v.number,
        "kwp": r["kwp"], "module_count": r["module_count"], "module": {"code": module.code, "name": module.name, "watt_peak": module.data["watt_peak"]},
        "inverter": r["inverter"], "battery_kwh": v.payload["battery_kwh"], "cost": pricing.for_quote(r["cost"], r["kwp"]),
        "figures": {k: r[k] for k in ("pv_kwh", "self_consumption", "autarky", "payback_years")},
        "tariff": {k: r["tariff"][k] for k in ("code", "name", "status", "ct_per_kwh", "years", "export_cap")},
        "assumptions": {k: r["assumptions"][k] for k in ("engine_version", "price_ct", "price_increase", "commissioning", "setback", "weather")},
        "measured": bool(p.measured and p.measured["matches"] and p.measured["roof"] == roof_key(v.payload)),
    }  # fmt: skip
    c = layouts.context(db, DesignPayload.model_validate(v.payload))
    layouts.ensure_on_sale(c)
    pdf = documents.quote_pdf(data, documents.roof_plan(c))
    replace_open(p)
    q = Quote(
        number=number,
        created_at=now(),
        version=v,
        valid_until=on + timedelta(days=VALID_DAYS),
        data=data,
        pdf=pdf,
        pdf_sha256=hashlib.sha256(pdf).hexdigest(),
    )
    p.quotes.append(q)
    p.status = "quoted"
    db.flush()
    audit(db, user, "send_quote", "project", p.id, number=data["number"], total=data["cost"]["total"])
    return q


def open_quote(p: Project, number: int) -> Quote:
    q = next((q for q in p.quotes if q.number == number), None)
    if q is None:
        raise not_found("Angebot")
    if p.status != "quoted" or q.status != "sent":
        raise conflict("quote_not_open", "Dieses Angebot ist nicht mehr offen. Bitte laden Sie die Seite neu.")
    return q


def accept(db: Session, p: Project, number: int, sha256: str, user: User) -> None:
    q = open_quote(p, number)
    if q.valid_until < today():
        raise conflict("quote_expired", "Das Angebot ist abgelaufen. Wir erstellen Ihnen gern ein neues.")
    if sha256 != q.pdf_sha256:
        raise conflict("quote_changed", "Das ist nicht das Angebot, das Sie gelesen haben. Bitte laden Sie die Seite neu.")
    old = accepted_quote(p)
    if old:
        old.status = "replaced"
    q.status, q.decided_at, p.status = "accepted", now(), "accepted"
    audit(db, user, "accept_quote", "project", p.id, number=q.data["number"], sha256=sha256)


def decline(db: Session, p: Project, number: int, reason: str, user: User) -> None:
    q = open_quote(p, number)
    q.status, q.decided_at = "declined", now()
    if accepted_quote(p):  # only the change was refused, the contract stays
        p.status = "accepted"
    else:
        close(p, "declined", reason)
    audit(db, user, "decline_quote", "project", p.id, number=q.data["number"])


def close(p: Project, status: str, reason: str) -> None:
    p.status, p.closed_reason, p.closed_at = status, reason, now()
    p.installer_id = p.starts_on = p.ends_on = None


def cancel(db: Session, p: Project, reason: str, user: User) -> None:
    """Customers can step back before the contract; after it (withdrawal, for example) the office closes the order."""
    expect(p, *(RUNNING if user.role != "customer" else BEFORE_CONTRACT))
    if user.role == "customer" and accepted_quote(p):
        raise conflict("contract_on_file", "Es gibt schon einen Vertrag. Bitte wenden Sie sich an uns.")
    replace_open(p)
    close(p, "cancelled", reason)
    audit(db, user, "cancel", "project", p.id)


def schedule(db: Session, p: Project, body: ScheduleIn, user: User) -> None:
    expect(p, "accepted", "scheduled")
    if not is_measured(p):
        raise conflict("not_measured", "Erst muss das Aufmaß des Dachs bestätigt sein.")
    if body.starts_on < today():
        raise AppError(422, "date_in_past", "Der Termin liegt in der Vergangenheit.")
    installer = db.scalar(select(User).where(User.id == body.installer_id, User.role == "installer", User.is_active).with_for_update())
    if installer is None:
        raise not_found("Monteur")
    end = body.starts_on + timedelta(days=body.days - 1)
    clash = db.scalar(
        select(Project.id).where(
            Project.installer_id == installer.id, Project.status == "scheduled", Project.id != p.id, Project.starts_on <= end, Project.ends_on >= body.starts_on
        )
    )  # fmt: skip
    if clash:
        raise conflict("installer_busy", "In dieser Zeit hat das Montageteam schon einen Termin.")
    p.installer, p.starts_on, p.ends_on, p.site_note, p.status = installer, body.starts_on, end, body.site_note, "scheduled"
    audit(db, user, "schedule", "project", p.id, starts_on=body.starts_on.isoformat(), installer=str(installer.id))


def finish(db: Session, p: Project, body: ProtocolIn, user: User) -> None:
    """Complete protocol of the assigned installer. It is written once and starts the one-month registration period."""
    expect(p, "scheduled")
    q = accepted_quote(p)
    assert q is not None and p.starts_on is not None
    if not p.starts_on <= body.commissioned_on <= today():
        raise AppError(422, "bad_commissioning_date", "Die Inbetriebnahme liegt zwischen dem ersten Montagetag und heute.")
    if sum(s.modules for s in body.strings) != q.data["module_count"]:
        raise AppError(422, "module_count_mismatch", f"Die Strings müssen zusammen {q.data['module_count']} Module ergeben.")
    p.protocol = body.model_dump(mode="json") | {"installer": user.name, "finished_at": now().isoformat()}
    p.commissioned_on = body.commissioned_on
    p.registration_due = add_month(body.commissioned_on)
    p.protocol_pdf = documents.protocol_pdf({
        "number": p.code, "customer": p.customer.name, "site": q.data["site"], "kwp": q.data["kwp"], "module_count": q.data["module_count"],
        "module": q.data["module"]["name"], "inverter": q.data["inverter"]["name"], "battery_kwh": q.data["battery_kwh"],
        "registration_due": p.registration_due.isoformat(), **p.protocol,
    })  # fmt: skip
    p.status = "commissioned"
    audit(db, user, "commission", "project", p.id, on=body.commissioned_on.isoformat())


def register(db: Session, p: Project, number: str, user: User) -> None:
    expect(p, "commissioned")
    p.registered_at, p.registration_number = now(), number
    audit(db, user, "register", "project", p.id)


def remove_for_design(db: Session, design_id: uuid.UUID) -> None:
    """Closed orders without a contract go with their design; everything else has to stay."""
    rows = list(db.scalars(select(Project).where(Project.design_id == design_id)))
    if any(p.status not in CLOSED for p in rows):
        raise conflict("design_in_use", "Zu diesem Entwurf läuft ein Vorgang. Bitte ziehen Sie erst die Anfrage zurück.")
    if any(q.status in ("accepted", "replaced") and q.decided_at for p in rows for q in p.quotes):
        raise conflict("contract_on_file", "Zu diesem Entwurf gibt es einen Vertrag, den wir aufbewahren müssen.")
    for p in rows:
        db.delete(p)
    db.flush()
