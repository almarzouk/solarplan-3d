"""Catalogue, prices, tariffs, setbacks, users and key figures."""

import uuid
from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from app.core.audit import audit
from app.core.db import get_db
from app.core.deps import ADMIN, STAFF
from app.core.errors import AppError, conflict, not_found
from app.core.security import hash_password
from app.models import (
    AuditLog,
    CatalogItem,
    Design,
    DesignVersion,
    PriceList,
    Project,
    SetbackRule,
    Simulation,
    TariffVersion,
    User,
    UserSession,
)
from app.modules.projects import due_soon
from app.schemas import Line, Text
from app.services import projects, tariffs

router = APIRouter(prefix="/admin", tags=["admin"])


class SetbackIn(BaseModel):
    edge_m: float = Field(ge=0, le=3)
    obstacle_m: float = Field(ge=0, le=3)
    party_wall_m: float = Field(ge=0, le=5)
    source: Line = Field(default="", max_length=500)
    confirmed: bool = False


class TariffIn(BaseModel):
    code: str = Field(min_length=3, max_length=40, pattern=r"^[A-Za-z0-9.\-]+$")
    name: Line = Field(min_length=3, max_length=160)
    valid_from: date
    valid_to: date
    status: Literal["in_force", "pending_approval", "unverified"]
    rules: dict[str, Any]
    source_url: str = Field(min_length=8, max_length=300, pattern=r"^https://")
    note: Text = Field(default="", max_length=2000)

    @field_validator("rules")
    @classmethod
    def _usable(cls, v: dict[str, Any]) -> dict[str, Any]:
        probe = TariffVersion(code="x", name="x", status="in_force", rules=v, source_url="", note="")
        try:
            for kwp in (0.5, 10, 19.9, 20, 49, 60, 100):
                tariffs.apply(probe, kwp, False)
        except (KeyError, TypeError, IndexError, ValueError) as e:
            raise ValueError("rules cannot be applied to all sizes up to 100 kW") from e
        return v


class TariffStatusIn(BaseModel):
    status: Literal["in_force", "pending_approval", "unverified"]
    is_active: bool = True


class PriceListIn(BaseModel):
    code: str = Field(min_length=3, max_length=40, pattern=r"^[A-Za-z0-9.\-]+$")
    valid_from: date
    base_eur: float = Field(ge=0, le=50_000)
    pv_tiers: list[tuple[float, float]] = Field(min_length=1, max_length=8)
    flat_mount_per_kwp: float = Field(ge=0, le=2000)
    battery_base: float = Field(ge=0, le=20_000)
    battery_per_kwh: float = Field(ge=0, le=3000)
    inverter_replacement_base: float = Field(ge=0, le=20_000)
    inverter_replacement_per_kw: float = Field(ge=0, le=2000)


class UserIn(BaseModel):
    email: EmailStr
    name: Line = Field(min_length=2, max_length=120)
    role: Literal["planner", "installer", "admin"]
    password: str = Field(min_length=12, max_length=200)


class ActiveIn(BaseModel):
    is_active: bool


@router.get("/overview")
def overview(user: User = Depends(STAFF), db: Session = Depends(get_db)) -> dict[str, Any]:
    current = (
        select(Simulation.result, Design.segment)
        .join(DesignVersion, DesignVersion.simulation_id == Simulation.id)
        .join(Design, (Design.id == DesignVersion.design_id) & (Design.current_version == DesignVersion.number))
    ).subquery()
    kwp = func.coalesce(func.sum(current.c.result["kwp"].as_float()), 0.0)
    rows = db.execute(select(current.c.segment, func.count(), kwp).group_by(current.c.segment)).all()
    since = func.now() - func.make_interval(0, 0, 0, 7)
    return {
        "designs": {seg: {"count": n, "kwp": round(k, 1)} for seg, n, k in rows},
        "projects": {s: n for s, n in db.execute(select(Project.status, func.count()).group_by(Project.status))},
        "registrations_due": due_soon(db, projects.today()),
        "customers": db.scalar(select(func.count()).where(User.role == "customer")),
        "simulations_7d": db.scalar(select(func.count()).where(Simulation.created_at > since)),
        "failed_7d": db.scalar(select(func.count()).where(Simulation.created_at > since, Simulation.status == "failed")),
    }


@router.get("/catalog")
def catalog(user: User = Depends(STAFF), db: Session = Depends(get_db)) -> dict[str, Any]:
    return {
        "items": [
            {"code": i.code, "kind": i.kind, "name": i.name, "is_active": i.is_active, "data": i.data}
            for i in db.scalars(select(CatalogItem).order_by(CatalogItem.kind, CatalogItem.sort))
        ],
        "price_lists": [
            {"code": p.code, "valid_from": p.valid_from, "data": p.data}
            for p in db.scalars(select(PriceList).order_by(PriceList.valid_from.desc()))
        ],
    }


@router.patch("/catalog/{code}")
def set_item_active(code: str, body: ActiveIn, user: User = Depends(ADMIN), db: Session = Depends(get_db)) -> dict[str, Any]:
    item = db.scalar(select(CatalogItem).where(CatalogItem.code == code))
    if item is None:
        raise not_found("Artikel")
    others = db.scalar(select(func.count()).where(CatalogItem.kind == item.kind, CatalogItem.is_active, CatalogItem.id != item.id))
    if not body.is_active and not others:
        raise conflict("last_item", "Mindestens ein Artikel dieser Art muss aktiv bleiben.")
    item.is_active = body.is_active
    audit(db, user, "set_active", "catalog_item", code, active=body.is_active)
    db.commit()
    return {"code": code, "is_active": item.is_active}


@router.post("/price-lists", status_code=201)
def add_price_list(body: PriceListIn, user: User = Depends(ADMIN), db: Session = Depends(get_db)) -> dict[str, Any]:
    """Prices are never edited in place: a new list replaces the old one from its date on."""
    steps = [t[0] for t in body.pv_tiers]
    if steps != sorted(set(steps)) or steps[-1] < 100:
        raise AppError(422, "bad_tiers", "Die Staffeln müssen aufsteigen und bis 100 kWp reichen.")
    if db.scalar(select(PriceList.id).where(PriceList.code == body.code)):
        raise conflict("code_taken", "Diese Bezeichnung gibt es schon.")
    data = body.model_dump(exclude={"code", "valid_from", "pv_tiers"}) | {
        "pv_tiers": [{"to_kwp": a, "eur_per_kwp": b} for a, b in body.pv_tiers]
    }
    db.add(PriceList(code=body.code, valid_from=body.valid_from, data=data))
    audit(db, user, "create", "price_list", body.code)
    db.commit()
    return {"code": body.code}


@router.get("/tariffs")
def tariff_list(user: User = Depends(STAFF), db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    return [
        {k: getattr(t, k) for k in ("code", "name", "valid_from", "valid_to", "status", "rules", "source_url", "note", "is_active")}
        for t in db.scalars(select(TariffVersion).order_by(TariffVersion.valid_from.desc()))
    ]


@router.post("/tariffs", status_code=201)
def add_tariff(body: TariffIn, user: User = Depends(ADMIN), db: Session = Depends(get_db)) -> dict[str, Any]:
    if body.valid_to < body.valid_from:
        raise AppError(422, "bad_period", "Das Ende liegt vor dem Beginn.")
    if db.scalar(select(TariffVersion.id).where(TariffVersion.code == body.code)):
        raise conflict("code_taken", "Diese Bezeichnung gibt es schon.")
    db.add(TariffVersion(**body.model_dump()))
    audit(db, user, "create", "tariff", body.code)
    db.commit()
    return {"code": body.code}


@router.patch("/tariffs/{code}")
def set_tariff_status(code: str, body: TariffStatusIn, user: User = Depends(ADMIN), db: Session = Depends(get_db)) -> dict[str, Any]:
    t = db.scalar(select(TariffVersion).where(TariffVersion.code == code))
    if t is None:
        raise not_found("Tarif")
    t.status, t.is_active = body.status, body.is_active
    audit(db, user, "set_status", "tariff", code, status=body.status, active=body.is_active)
    db.commit()
    return {"code": code, "status": t.status, "is_active": t.is_active}


@router.get("/setbacks")
def setbacks(user: User = Depends(STAFF), db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    return [
        {k: getattr(s, k) for k in ("state", "name", "edge_m", "obstacle_m", "party_wall_m", "source", "confirmed")}
        for s in db.scalars(select(SetbackRule).order_by(SetbackRule.name))
    ]


@router.put("/setbacks/{state}")
def update_setback(state: str, body: SetbackIn, user: User = Depends(STAFF), db: Session = Depends(get_db)) -> dict[str, Any]:
    s = db.scalar(select(SetbackRule).where(SetbackRule.state == state))
    if s is None:
        raise not_found("Bundesland")
    for k, v in body.model_dump().items():
        setattr(s, k, v)
    audit(db, user, "update", "setback", state, **body.model_dump())
    db.commit()
    return {"state": state, **body.model_dump()}


@router.get("/users")
def users(
    q: str = Query(default="", max_length=80),
    role: str = Query(default="", pattern="^(customer|planner|installer|admin)?$"),
    page: int = Query(default=1, ge=1, le=1000),
    user: User = Depends(ADMIN),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    stmt = select(User)
    if user.is_demo:
        stmt = stmt.where(User.is_seed)
    if role:
        stmt = stmt.where(User.role == role)
    if q:
        like = f"%{q.replace('%', '').replace('_', '')}%"
        stmt = stmt.where(User.name.ilike(like) if user.is_demo else or_(User.name.ilike(like), User.email.ilike(like)))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(User.name).limit(25).offset((page - 1) * 25))
    return {
        "items": [
            {"id": u.id, "name": u.name, "email": u.email if not (user.is_demo and u.password_hash) else "", "role": u.role, "is_active": u.is_active, "is_demo": u.is_demo, "created_at": u.created_at}
            for u in rows
        ],
        "total": total, "page": page, "pages": max(1, -(-total // 25)),
    }  # fmt: skip


@router.post("/users", status_code=201)
def add_user(body: UserIn, user: User = Depends(ADMIN), db: Session = Depends(get_db)) -> dict[str, Any]:
    if db.scalar(select(User.id).where(func.lower(User.email) == body.email.lower())):
        raise conflict("email_taken", "Zu dieser E-Mail-Adresse gibt es bereits ein Konto.")
    u = User(email=body.email.lower(), name=body.name.strip(), role=body.role, password_hash=hash_password(body.password))
    db.add(u)
    db.flush()
    audit(db, user, "create", "user", u.id, role=u.role)
    db.commit()
    return {"id": u.id}


@router.patch("/users/{user_id}")
def set_user_active(user_id: uuid.UUID, body: ActiveIn, user: User = Depends(ADMIN), db: Session = Depends(get_db)) -> dict[str, Any]:
    u = db.get(User, user_id)
    if u is None:
        raise not_found("Konto")
    if u.id == user.id:
        raise conflict("own_account", "Das eigene Konto lässt sich nicht sperren.")
    u.is_active = body.is_active
    if not u.is_active:
        db.execute(delete(UserSession).where(UserSession.user_id == u.id))
    audit(db, user, "set_active", "user", u.id, active=body.is_active)
    db.commit()
    return {"id": u.id, "is_active": u.is_active}


@router.get("/audit")
def audit_log(user: User = Depends(ADMIN), db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    stmt = select(AuditLog, User.name).outerjoin(User, AuditLog.user_id == User.id)
    if user.is_demo:
        stmt = stmt.where(User.is_seed)
    rows = db.execute(stmt.order_by(AuditLog.created_at.desc()).limit(100))
    return [{"id": a.id, "at": a.created_at, "user": n, "action": a.action, "entity": a.entity, "entity_id": a.entity_id} for a, n in rows]
