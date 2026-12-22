import uuid
from typing import Any

from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db
from app.core.deps import limit, optional_user
from app.core.errors import AppError, not_found
from app.models import Simulation, User
from app.schemas import DesignPayload
from app.services import simulations

router = APIRouter(prefix="/simulations", tags=["simulations"])
MAX_WAITING = 60


def out(db: Session, s: Simulation) -> dict[str, Any]:
    ahead = 0
    if s.status == "queued":
        ahead = db.scalar(select(func.count()).where(Simulation.status == "queued", Simulation.created_at < s.created_at)) or 0
    return {
        "id": s.id, "status": s.status, "ahead": ahead, "error": s.error, "result": s.result, "input": s.input,
        "engine_version": s.engine_version, "created_at": s.created_at, "expires_at": s.expires_at,
    }  # fmt: skip


@router.post("", status_code=202, dependencies=[Depends(limit("simulate", lambda: get_settings().simulations_per_hour, 3600))])
def create(body: DesignPayload, user: User | None = Depends(optional_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    waiting = db.scalar(select(func.count()).where(Simulation.status == "queued")) or 0
    if waiting >= MAX_WAITING:
        raise AppError(503, "queue_full", "Gerade laufen sehr viele Berechnungen. Bitte versuchen Sie es in einigen Minuten erneut.")
    return out(db, simulations.enqueue(db, body, user))


@router.get("/{sim_id}")
def read(
    sim_id: uuid.UUID, response: Response, user: User | None = Depends(optional_user), db: Session = Depends(get_db)
) -> dict[str, Any]:
    s = simulations.for_reader(db, sim_id, user)
    if s is None:
        raise not_found("Berechnung")
    response.headers["Cache-Control"] = "no-store"
    return out(db, s)
