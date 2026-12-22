"""Orders for customers and planners: request, review, quote, acceptance, installation date, registration."""

import uuid
from datetime import date, timedelta
from typing import Any

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload, undefer

from app.core.db import get_db
from app.core.deps import STAFF, current_user, limit, may_see, require
from app.core.errors import forbidden, not_found
from app.models import DesignVersion, Project, Quote, User
from app.modules.designs import SaveIn, finished_simulation, owned, private_copy, version_out
from app.schemas import AcceptIn, DesignPayload, MeasureIn, QuoteIn, ReasonIn, RegistrationIn, RequestIn, ScheduleIn
from app.services import documents, layouts, projects

router = APIRouter(prefix="/projects", tags=["projects"])
CUSTOMER = require("customer")
STATES = "requested|review|quoted|accepted|scheduled|commissioned|declined|cancelled"


def visible(db: Session, project_id: uuid.UUID, user: User) -> Project:
    """Customers see their own orders, planners and admins all. Installers use /jobs. Others get 404."""
    p = db.scalar(select(Project).where(Project.id == project_id))
    if p is None or not may_see(user, p.customer):
        raise not_found("Vorgang")
    return p


def own(db: Session, project_id: uuid.UUID, user: User) -> Project:
    p = projects.lock(db, visible(db, project_id, user).id)
    if p.customer_id != user.id:
        raise forbidden()
    return p


def quote_out(q: Quote) -> dict[str, Any]:
    return {
        "number": q.number, "status": "expired" if q.status == "sent" and q.valid_until < projects.today() else q.status,
        "created_at": q.created_at, "valid_until": q.valid_until, "decided_at": q.decided_at, "pdf_sha256": q.pdf_sha256, "data": q.data,
    }  # fmt: skip


def summary(p: Project) -> dict[str, Any]:
    q = projects.accepted_quote(p) or (p.quotes[-1] if p.quotes else None)
    return {
        "id": p.id, "code": p.code, "status": p.status, "customer": p.customer.name, "planner": p.planner.name if p.planner else None,
        "address": f"{p.street}, {p.postcode} {p.town}", "design_id": p.design_id, "design": p.design.name, "segment": p.design.segment,
        "created_at": p.created_at, "updated_at": p.updated_at, "total": q.data["cost"]["total"] if q else None, "kwp": q.data["kwp"] if q else None,
        "starts_on": p.starts_on, "ends_on": p.ends_on, "commissioned_on": p.commissioned_on,
        "registration_due": p.registration_due, "registered_at": p.registered_at,
    }  # fmt: skip


def detail(p: Project, user: User) -> dict[str, Any]:
    staff = user.role != "customer"
    measured = p.measured and {k: p.measured[k] for k in ("matches", "method", "version", "at", *(("note", "by") if staff else ()))}
    return summary(p) | {
        "phone": p.phone, "email": p.customer.email, "message": p.message, "measured": measured, "roof_confirmed": projects.is_measured(p),
        "current_version": p.design.current_version, "versions": [{"number": v.number, "created_at": v.created_at, "note": v.note} for v in p.design.versions],
        "quotes": [quote_out(q) for q in p.quotes], "installer": p.installer.name if p.installer else None,
        "installer_id": p.installer_id if staff else None, "site_note": p.site_note if staff else "", "has_protocol": p.protocol is not None,
        "registration_number": p.registration_number, "closed_reason": p.closed_reason, "closed_at": p.closed_at,
    }  # fmt: skip


@router.get("")
def index(
    q: str = Query(default="", max_length=80),
    status: str = Query(default="", pattern=f"^({STATES})?$"),
    page: int = Query(default=1, ge=1, le=1000),
    user: User = Depends(require("customer", "planner", "admin")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    stmt = select(Project).join(User, Project.customer_id == User.id)
    if user.role == "customer":
        stmt = stmt.where(Project.customer_id == user.id)
    if user.is_demo:
        stmt = stmt.where(User.is_seed)
    if q:
        like = f"%{q.replace('%', '').replace('_', '')}%"
        stmt = stmt.where(or_(User.name.ilike(like), Project.town.ilike(like), Project.street.ilike(like)))
    counts: dict[str, int] = {s: n for s, n in db.execute(stmt.with_only_columns(Project.status, func.count()).group_by(Project.status))}
    if status:
        stmt = stmt.where(Project.status == status)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    load = [selectinload(x) for x in (Project.customer, Project.planner, Project.design, Project.quotes)]
    rows = db.scalars(stmt.options(*load).order_by(Project.updated_at.desc()).limit(20).offset((page - 1) * 20))
    return {"items": [summary(p) for p in rows], "counts": counts, "total": total, "page": page, "pages": max(1, -(-total // 20))}


@router.post("", status_code=201, dependencies=[Depends(limit("request", lambda: 20, 3600))])
def create(body: RequestIn, user: User = Depends(CUSTOMER), db: Session = Depends(get_db)) -> dict[str, Any]:
    p = projects.request(db, owned(db, body.design_id, user), body, user)
    db.commit()
    return detail(p, user)


@router.get("/installers")
def installers(user: User = Depends(STAFF), db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    """Who can be sent out, and when each one is already busy."""
    busy: dict[uuid.UUID, list[dict[str, Any]]] = {}
    for p in db.scalars(
        select(Project).where(Project.status == "scheduled", Project.ends_on >= projects.today()).order_by(Project.starts_on)
    ):
        assert p.installer_id is not None
        busy.setdefault(p.installer_id, []).append({"from": p.starts_on, "to": p.ends_on, "code": p.code})
    rows = db.scalars(select(User).where(User.role == "installer", User.is_active).order_by(User.name))
    return [{"id": u.id, "name": u.name, "busy": busy.get(u.id, [])} for u in rows]


@router.get("/{project_id}")
def read(project_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    return detail(visible(db, project_id, user), user)


@router.get("/{project_id}/design")
def read_design(project_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    """The accepted version once there is a contract, the newest one before."""
    p = visible(db, project_id, user)
    q = projects.accepted_quote(p)
    return version_out(q.version if q and p.status not in projects.BEFORE_CONTRACT else projects.current_version(p))


def svg(db: Session, v: DesignVersion) -> Response:
    plan = documents.roof_plan(layouts.context(db, DesignPayload.model_validate(v.payload)))
    return Response(
        plan, media_type="image/svg+xml", headers={"Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'"}
    )


def pdf(content: bytes, name: str) -> Response:
    headers = {
        "Content-Disposition": f'inline; filename="{name}.pdf"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
    }
    return Response(content, media_type="application/pdf", headers=headers)


@router.get("/{project_id}/quotes/{number}/pdf")
def quote_pdf(project_id: uuid.UUID, number: int, user: User = Depends(current_user), db: Session = Depends(get_db)) -> Response:
    p = visible(db, project_id, user)
    q = db.scalar(select(Quote).where(Quote.project_id == p.id, Quote.number == number).options(undefer(Quote.pdf)))
    if q is None:
        raise not_found("Angebot")
    return pdf(q.pdf, f"Angebot-{q.data['number']}")


@router.get("/{project_id}/protocol.pdf")
def protocol_pdf(project_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> Response:
    p = visible(db, project_id, user)
    if p.protocol_pdf is None:
        raise not_found("Protokoll")
    return pdf(p.protocol_pdf, f"Inbetriebnahme-{p.code}")


@router.get("/{project_id}/registration.ics")
def registration_ics(project_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> Response:
    """Calendar entry for the registration deadline with alarms two weeks and three days before."""
    p = visible(db, project_id, user)
    if p.registration_due is None:
        raise not_found("Termin")
    day, after = (d.strftime("%Y%m%d") for d in (p.registration_due, p.registration_due + timedelta(days=1)))
    alarm = [f"BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:Marktstammdatenregister\r\nTRIGGER:-P{n}D\r\nEND:VALARM" for n in (14, 3)]
    lines = [
        "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Mertenhof Solar//SolarPlan 3D//DE", "BEGIN:VEVENT", f"UID:{p.id}@solarplan-3d",
        f"DTSTAMP:{p.updated_at.strftime('%Y%m%dT%H%M%SZ')}", f"DTSTART;VALUE=DATE:{day}", f"DTEND;VALUE=DATE:{after}",
        "SUMMARY:Frist: PV-Anlage im Marktstammdatenregister eintragen", "URL:https://www.marktstammdatenregister.de", *alarm, "END:VEVENT", "END:VCALENDAR", "",
    ]  # fmt: skip
    headers = {"Content-Disposition": 'attachment; filename="marktstammdatenregister.ics"', "Cache-Control": "private, no-store"}
    return Response("\r\n".join(lines), media_type="text/calendar", headers=headers)


@router.post("/{project_id}/quotes/{number}/accept")
def accept(
    project_id: uuid.UUID, number: int, body: AcceptIn, user: User = Depends(CUSTOMER), db: Session = Depends(get_db)
) -> dict[str, Any]:
    p = own(db, project_id, user)
    projects.accept(db, p, number, body.pdf_sha256, user)
    db.commit()
    return detail(p, user)


@router.post("/{project_id}/quotes/{number}/decline")
def decline(
    project_id: uuid.UUID, number: int, body: ReasonIn, user: User = Depends(CUSTOMER), db: Session = Depends(get_db)
) -> dict[str, Any]:
    p = own(db, project_id, user)
    projects.decline(db, p, number, body.reason, user)
    db.commit()
    return detail(p, user)


@router.post("/{project_id}/cancel")
def cancel(project_id: uuid.UUID, body: ReasonIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    p = projects.lock(db, visible(db, project_id, user).id)
    projects.cancel(db, p, body.reason, user)
    db.commit()
    return detail(p, user)


@router.post("/{project_id}/registration")
def register(project_id: uuid.UUID, body: RegistrationIn, user: User = Depends(CUSTOMER), db: Session = Depends(get_db)) -> dict[str, Any]:
    p = own(db, project_id, user)
    projects.register(db, p, body.number, user)
    db.commit()
    return detail(p, user)


@router.post("/{project_id}/versions", status_code=201)
def add_version(project_id: uuid.UUID, body: SaveIn, user: User = Depends(STAFF), db: Session = Depends(get_db)) -> dict[str, Any]:
    p = projects.lock(db, project_id)
    sim = private_copy(db, finished_simulation(db, body.simulation_id, user), p.customer_id)
    projects.add_version(db, p, sim, body.note, user)
    db.commit()
    return detail(p, user)


@router.post("/{project_id}/measurement")
def measure(project_id: uuid.UUID, body: MeasureIn, user: User = Depends(STAFF), db: Session = Depends(get_db)) -> dict[str, Any]:
    p = projects.lock(db, project_id)
    projects.measure(db, p, body, user)
    db.commit()
    return detail(p, user)


@router.post("/{project_id}/quotes", status_code=201)
def send_quote(project_id: uuid.UUID, body: QuoteIn, user: User = Depends(STAFF), db: Session = Depends(get_db)) -> dict[str, Any]:
    p = projects.lock(db, project_id)
    projects.send_quote(db, p, body.note, user)
    db.commit()
    return detail(p, user)


@router.post("/{project_id}/schedule")
def schedule(project_id: uuid.UUID, body: ScheduleIn, user: User = Depends(STAFF), db: Session = Depends(get_db)) -> dict[str, Any]:
    p = projects.lock(db, project_id)
    projects.schedule(db, p, body, user)
    db.commit()
    return detail(p, user)


def due_soon(db: Session, on: date) -> int:
    stmt = select(func.count()).where(Project.registration_due <= on + timedelta(days=14), Project.registered_at.is_(None))
    return db.scalar(stmt) or 0
