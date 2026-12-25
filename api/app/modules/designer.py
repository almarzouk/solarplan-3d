"""Stateless helpers of the 3D designer. They compute geometry and layouts and store nothing."""

import threading
from typing import Any

from fastapi import APIRouter, Depends
from shapely.geometry import Polygon
from solarengine.geometry import GeometryError
from solarengine.layout import FillRequest, fill
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db
from app.core.deps import limit, optional_user
from app.core.errors import AppError
from app.models import CatalogItem, SetbackRule, TariffVersion
from app.schemas import MAX_KWP, MAX_MODULES, DesignPayload, FillIn, GeometryIn, ManualBuilding, OfficialBuildingIn
from app.services import layouts, lod2, pricing

from . import sites

router = APIRouter(prefix="/designer", tags=["designer"], dependencies=[Depends(optional_user)])
compute = Depends(limit("designer", lambda: 240))
_fills = threading.BoundedSemaphore(2)  # the only heavy step here; more at once would hold up everybody


@router.get("/config")
def config(db: Session = Depends(get_db)) -> dict[str, Any]:
    items = db.scalars(select(CatalogItem).where(CatalogItem.is_active).order_by(CatalogItem.kind, CatalogItem.sort))
    states = db.scalars(select(SetbackRule).order_by(SetbackRule.name))
    tariffs = db.scalars(select(TariffVersion).where(TariffVersion.is_active).order_by(TariffVersion.valid_from))
    return {
        "demo_mode": get_settings().demo_mode,
        "max_modules": MAX_MODULES,
        "max_kwp": MAX_KWP,
        "catalog": [{"code": i.code, "kind": i.kind, "name": i.name, **i.data} for i in items],
        "states": [
            {
                "code": s.state,
                "name": s.name,
                "edge_m": s.edge_m,
                "obstacle_m": s.obstacle_m,
                "party_wall_m": s.party_wall_m,
                "confirmed": s.confirmed,
            }
            for s in states
        ],
        "tariffs": [
            {
                "code": t.code,
                "name": t.name,
                "valid_from": t.valid_from,
                "valid_to": t.valid_to,
                "status": t.status,
                "source_url": t.source_url,
                "note": t.note,
            }
            for t in tariffs
        ],
    }


def surveyed(db: Session, b: ManualBuilding | OfficialBuildingIn) -> dict[str, Any]:
    """What only the survey knows about a building."""
    if isinstance(b, ManualBuilding):
        return {"aerial": None, "use": None}
    official = lod2.get(db, b.id)
    return {"aerial": sites.aerial_info(official), "use": official.use}


@router.post("/geometry", dependencies=[compute])
def geometry(body: GeometryIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    building, neighbours = layouts.make_building(db, body.building)
    return layouts.building_out(building, neighbours) | surveyed(db, body.building)


@router.post("/check", dependencies=[compute])
def check(body: DesignPayload, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Geometry with usable areas, rule violations and the price for the current layout."""
    c = layouts.context(db, body)
    kwp = len(c.modules) * c.module_type.watt_peak / 1000
    flat = any(m.tilt > 0.5 for m in c.modules)
    return {
        "building": layouts.building_out(c.building, c.neighbours, c) | surveyed(db, body.building),
        "violations": layouts.violations(c),
        "kwp": round(kwp, 3),
        "cost": pricing.quote_lines(pricing.active_price_list(db), body.segment, kwp, flat, body.battery_kwh) if c.modules else None,
        "inverter": pricing.pick_inverter(db, kwp).name if c.modules else None,
    }


@router.post("/fill", dependencies=[Depends(limit("fill", lambda: 60))])
def fill_area(body: FillIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Fill one area. Modules of the same area are replaced, all others stay and are kept clear of."""
    p, a = body.design, body.area
    c = layouts.context(db, p)
    try:
        face = c.building.face(a.face)
    except GeometryError as e:
        raise layouts.geometry_error(e) from e
    others = [m for m, src in zip(c.modules, p.modules, strict=True) if src.area != a.id]
    room = min(MAX_MODULES, int(MAX_KWP * 1000 // c.module_type.watt_peak)) - len(others)
    wanted = room if body.max_modules is None else min(room, body.max_modules)
    if body.target_kwh is not None:
        # First estimate for a yearly target: typical German yield, reduced for steep north faces. The simulation gives the real figure.
        per_module = c.module_type.watt_peak / 1000 * _rough_yield(face.pitch, face.azimuth, a.mode)
        wanted = min(wanted, max(1, -int(-body.target_kwh // per_module)))
    if wanted <= 0:
        return {"modules": [], "limited": True}
    if a.mode != "flush" and not face.is_flat:
        raise AppError(422, "tilt_on_pitched", "Aufständerungen sind nur auf Flachdächern vorgesehen.")
    req = FillRequest(
        mode=a.mode, orientation=a.orientation, tilt=a.tilt, row_gap=a.row_gap, align=a.align, max_modules=None,
        prefix=f"{a.id}-", latitude=p.location.lat, keep=others,
    )  # fmt: skip
    drawn = Polygon(a.polygon) if a.polygon else None
    layouts.ensure_fill_size(min(face.area, drawn.area) if drawn else face.area)
    db.commit()  # gives the connection back while we calculate
    if not _fills.acquire(timeout=5):
        raise AppError(503, "busy", "Der Server ist gerade ausgelastet. Bitte versuchen Sie es gleich noch einmal.")
    try:
        mods = fill(c.building, face, drawn, c.obstacles, c.module_type, c.rules, req)
    except GeometryError as e:
        raise layouts.geometry_error(e) from e
    finally:
        _fills.release()
    if a.mode == "eastwest":
        wanted -= wanted % 2  # always whole pairs
    return {
        "modules": [
            {"id": m.id, "face": m.face, "x": m.x, "y": m.y, "rot": round(m.rot, 3), "portrait": m.portrait, "tilt": m.tilt, "area": a.id}
            for m in mods[:wanted]
        ],
        "limited": len(mods) > wanted,
    }


def _rough_yield(pitch: float, azimuth: float, mode: str) -> float:
    if mode == "eastwest":
        return 870.0
    if mode == "south":
        return 960.0
    off = abs((azimuth - 180 + 180) % 360 - 180) / 180
    return 1000.0 - 750.0 * off**1.5 * min(pitch, 60) / 45
