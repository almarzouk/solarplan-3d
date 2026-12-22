"""The installer's view: own appointments, what to build and the protocol. No price, no quote, no yield figure leaves here."""

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Response
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.db import get_db
from app.core.deps import require
from app.core.errors import not_found
from app.models import Project, User
from app.modules.designs import plan_svg
from app.modules.projects import pdf
from app.schemas import ProtocolIn
from app.services import projects

router = APIRouter(prefix="/jobs", tags=["jobs"])
INSTALLER = require("installer")


def mine(db: Session, project_id: uuid.UUID, user: User) -> Project:
    p = db.scalar(select(Project).where(Project.id == project_id, Project.installer_id == user.id))
    if p is None or (user.is_demo and not p.customer.is_seed):
        raise not_found("Termin")
    return p


def job_out(p: Project) -> dict[str, Any]:
    q = projects.accepted_quote(p)
    assert q is not None
    return {
        "id": p.id, "code": p.code, "status": p.status, "starts_on": p.starts_on, "ends_on": p.ends_on, "customer": p.customer.name, "phone": p.phone,
        "address": f"{p.street}, {p.postcode} {p.town}", "kwp": q.data["kwp"], "module_count": q.data["module_count"], "commissioned_on": p.commissioned_on,
    }  # fmt: skip


@router.get("")
def index(user: User = Depends(INSTALLER), db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    stmt = select(Project).where(Project.installer_id == user.id).options(selectinload(Project.customer), selectinload(Project.quotes))
    if user.is_demo:
        stmt = stmt.where(Project.customer.has(User.is_seed))
    return [job_out(p) for p in db.scalars(stmt.order_by(Project.starts_on.desc()).limit(100))]


@router.get("/{project_id}")
def read(project_id: uuid.UUID, user: User = Depends(INSTALLER), db: Session = Depends(get_db)) -> dict[str, Any]:
    p = mine(db, project_id, user)
    q = projects.accepted_quote(p)
    assert q is not None
    d, m = q.version.payload, p.measured or {}
    faces: dict[tuple[str, float], int] = {}
    for x in d["modules"]:
        faces[(x["face"], x["tilt"])] = faces.get((x["face"], x["tilt"]), 0) + 1
    setback = q.data["assumptions"]["setback"]
    return job_out(p) | {
        "site_note": p.site_note, "design_version": q.version.number,
        "module": q.data["module"], "inverter": q.data["inverter"]["name"], "battery_kwh": q.data["battery_kwh"],
        "faces": [{"face": f, "tilt": t, "modules": n} for (f, t), n in sorted(faces.items())],
        "setback": {k: setback[k] for k in ("edge_m", "obstacle_m", "party_wall_m")},
        "measured": {k: m[k] for k in ("method", "note", "at")} if m.get("matches") else None,
        "protocol": p.protocol, "today": projects.today(),
    }  # fmt: skip


@router.get("/{project_id}/plan.svg")
def plan(project_id: uuid.UUID, user: User = Depends(INSTALLER), db: Session = Depends(get_db)) -> Response:
    q = projects.accepted_quote(mine(db, project_id, user))
    assert q is not None
    return plan_svg(db, q.version)


@router.get("/{project_id}/protocol.pdf")
def protocol_pdf(project_id: uuid.UUID, user: User = Depends(INSTALLER), db: Session = Depends(get_db)) -> Response:
    p = mine(db, project_id, user)
    if p.protocol_pdf is None:
        raise not_found("Protokoll")
    return pdf(p.protocol_pdf, f"Inbetriebnahme-{p.code}")


@router.post("/{project_id}/protocol", status_code=201)
def finish(project_id: uuid.UUID, body: ProtocolIn, user: User = Depends(INSTALLER), db: Session = Depends(get_db)) -> dict[str, Any]:
    p = projects.lock(db, mine(db, project_id, user).id)
    if p.installer_id != user.id:  # reassigned while we waited for the lock
        raise not_found("Termin")
    projects.finish(db, p, body, user)
    db.commit()
    return read(project_id, user, db)
