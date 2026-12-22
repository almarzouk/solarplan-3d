import uuid
from typing import Any

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.audit import audit
from app.core.db import get_db
from app.core.deps import current_user, may_see
from app.core.errors import AppError, conflict, forbidden, not_found
from app.models import Design, DesignVersion, Simulation, User
from app.schemas import DesignPayload, Line, Text
from app.services import documents, layouts, projects, simulations

router = APIRouter(prefix="/designs", tags=["designs"])


class SaveIn(BaseModel):
    simulation_id: uuid.UUID
    name: Line = Field(min_length=1, max_length=120)
    note: Text = Field(default="", max_length=500)


class RenameIn(BaseModel):
    name: Line = Field(min_length=1, max_length=120)


def visible(db: Session, design_id: uuid.UUID, user: User) -> Design:
    """Customers see their own designs, planners and admins all. Others get 404, so ids reveal nothing."""
    d = db.scalar(select(Design).where(Design.id == design_id).options(selectinload(Design.versions)))
    if d is None or not may_see(user, d.owner):
        raise not_found("Entwurf")
    return d


def owned(db: Session, design_id: uuid.UUID, user: User) -> Design:
    db.execute(select(Design.id).where(Design.id == design_id).with_for_update())  # a request and a new version must not cross
    d = visible(db, design_id, user)
    if d.owner_id != user.id:
        raise forbidden()
    return d


def summary(d: Design, sim: Simulation | None) -> dict[str, Any]:
    r = (sim.result if sim else None) or {}
    return {
        "id": d.id, "name": d.name, "segment": d.segment, "address": d.address, "version": d.current_version,
        "created_at": d.created_at, "updated_at": d.updated_at, "customer": d.owner.name,
        "kwp": r.get("kwp"), "module_count": r.get("module_count"),
        "pv_kwh": r.get("pv_kwh", {}).get("mean"), "autarky": r.get("autarky", {}).get("mean"),
        "payback_years": r.get("payback_years", {}).get("mean"), "total": r.get("cost", {}).get("total"),
    }  # fmt: skip


def version_out(v: DesignVersion) -> dict[str, Any]:
    return {
        "number": v.number, "created_at": v.created_at, "note": v.note, "payload": v.payload,
        "simulation_id": v.simulation_id, "result": v.simulation.result, "engine_version": v.simulation.engine_version,
    }  # fmt: skip


def plan_svg(db: Session, v: DesignVersion) -> Response:
    plan = documents.roof_plan(layouts.context(db, DesignPayload.model_validate(v.payload)))
    return Response(
        plan, media_type="image/svg+xml", headers={"Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'"}
    )


def finished_simulation(db: Session, sim_id: uuid.UUID, user: User) -> Simulation:
    sim = simulations.for_reader(db, sim_id, user)
    if sim is None:
        raise not_found("Berechnung")
    if sim.status != "done":
        raise AppError(409, "simulation_not_done", "Die Berechnung ist noch nicht fertig.")
    return sim


def private_copy(db: Session, sim: Simulation, owner_id: uuid.UUID) -> Simulation:
    """A result may be saved more than once; every saved version owns its own row."""
    if sim.owner_id in (None, owner_id) and not db.scalar(select(DesignVersion.id).where(DesignVersion.simulation_id == sim.id)):
        return sim
    copy = Simulation(
        id=uuid.uuid4(), status="done", input=sim.input, input_hash=sim.input_hash, result=sim.result, engine_version=sim.engine_version,
        tariff_id=sim.tariff_id, price_list_id=sim.price_list_id, owner_id=owner_id, finished_at=sim.finished_at,
    )  # fmt: skip
    db.add(copy)
    return copy


@router.get("")
def index(
    q: str = Query(default="", max_length=80),
    segment: str = Query(default="", pattern="^(home|business)?$"),
    page: int = Query(default=1, ge=1, le=1000),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if user.role == "installer":
        raise forbidden()
    stmt = select(Design).join(User, Design.owner_id == User.id)
    if user.role == "customer":
        stmt = stmt.where(Design.owner_id == user.id)
    if user.is_demo:
        stmt = stmt.where(User.is_seed)
    if segment:
        stmt = stmt.where(Design.segment == segment)
    if q:
        like = f"%{q.replace('%', '').replace('_', '')}%"
        stmt = stmt.where(or_(Design.name.ilike(like), Design.address.ilike(like), User.name.ilike(like)))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.options(selectinload(Design.owner)).order_by(Design.updated_at.desc()).limit(20).offset((page - 1) * 20)).all()
    sims = {
        v.design_id: v.simulation
        for v in db.scalars(
            select(DesignVersion).where(DesignVersion.design_id.in_([d.id for d in rows])).options(selectinload(DesignVersion.simulation))
        )
        if any(d.id == v.design_id and d.current_version == v.number for d in rows)
    }
    return {"items": [summary(d, sims.get(d.id)) for d in rows], "total": total, "page": page, "pages": max(1, -(-total // 20))}


@router.post("", status_code=201)
def create(body: SaveIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    if user.role != "customer":
        raise AppError(403, "customers_only", "Entwürfe speichern Kundinnen und Kunden in ihrem eigenen Konto.")
    sim = private_copy(db, finished_simulation(db, body.simulation_id, user), user.id)
    p = DesignPayload.model_validate(sim.input)
    d = Design(owner_id=user.id, owner=user, name=body.name.strip(), segment=p.segment, versions=[])
    db.add(d)
    simulations.save_version(db, d, p, sim, user, body.note)
    db.flush()
    audit(db, user, "create", "design", d.id)
    db.commit()
    return summary(d, sim)


@router.get("/{design_id}")
def read(design_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    d = visible(db, design_id, user)
    order = projects.open_project(db, d.id)
    current = next(v for v in d.versions if v.number == d.current_version)
    return summary(d, current.simulation) | {
        "current": version_out(current),
        "order": {"id": order.id, "code": order.code} if order else None,
        "versions": [{"number": v.number, "created_at": v.created_at, "note": v.note} for v in d.versions],
    }


@router.get("/{design_id}/plan.svg")
def plan(design_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> Response:
    d = visible(db, design_id, user)
    return plan_svg(db, next(v for v in d.versions if v.number == d.current_version))


@router.get("/{design_id}/versions/{number}")
def read_version(design_id: uuid.UUID, number: int, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    v = next((v for v in visible(db, design_id, user).versions if v.number == number), None)
    if v is None:
        raise not_found("Version")
    return version_out(v)


@router.post("/{design_id}/versions", status_code=201)
def add_version(design_id: uuid.UUID, body: SaveIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    d = owned(db, design_id, user)
    if projects.open_project(db, d.id):
        raise conflict("design_in_order", "Zu diesem Entwurf läuft ein Vorgang. Speichern Sie Änderungen als eigenen Entwurf.")
    sim = private_copy(db, finished_simulation(db, body.simulation_id, user), d.owner_id)
    d.name = body.name.strip()
    v = simulations.save_version(db, d, DesignPayload.model_validate(sim.input), sim, user, body.note)
    audit(db, user, "add_version", "design", d.id, number=v.number)
    db.commit()
    return summary(d, sim)


@router.patch("/{design_id}")
def rename(design_id: uuid.UUID, body: RenameIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    d = owned(db, design_id, user)
    d.name = body.name.strip()
    db.commit()
    return {"id": d.id, "name": d.name}


@router.delete("/{design_id}", status_code=204)
def remove(design_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> None:
    d = owned(db, design_id, user)
    projects.remove_for_design(db, d.id)
    sims = [v.simulation_id for v in d.versions]
    audit(db, user, "delete", "design", d.id)
    db.delete(d)
    db.flush()
    db.execute(delete(Simulation).where(Simulation.id.in_(sims)))
    db.commit()
