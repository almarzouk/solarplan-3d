"""Translate a design payload into engine objects and check it against the placement rules."""

from __future__ import annotations

import hashlib
import json
import math
from dataclasses import dataclass
from typing import Any

import numpy as np
from solarengine.geometry import Building, Face, GeometryError, build_manual, ring_edges
from solarengine.layout import Module, ModuleType, RoofObstacle, Rules, usable_area, validate
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import CatalogItem, SetbackRule
from app.schemas import MAX_KWP, DesignPayload, ManualBuilding, OfficialBuildingIn

from . import lod2

MAX_ROOF_M2 = 10_000.5  # 100 by 100 metres, for roofs drawn by hand; 100 kWp need far less
MAX_FILL_M2 = 60_000  # filling takes about half a second then
DEFAULT_RULE = SetbackRule(state="", name="Standard", edge_m=0.3, obstacle_m=0.2, party_wall_m=1.25, source="", confirmed=False)


@dataclass(frozen=True)
class Context:
    """Everything the rules need for one design."""

    building: Building
    module_type: ModuleType
    item: CatalogItem
    rules: Rules
    setback: SetbackRule
    obstacles: list[RoofObstacle]
    modules: list[Module]
    neighbours: list[dict[str, Any]]
    site: str  # identifies the surroundings of an official building; empty for a drawn one

    @property
    def neighbour_edges(self) -> np.ndarray | None:
        """Roof edges of neighbours that rise above the lowest edge of this roof; lower ones cannot shade it."""
        low = min(float(f.polygon[:, 2].min()) for f in self.building.faces)
        rings = [np.array(r) for n in self.neighbours for r in n["roofs"] if max(p[2] for p in r) > low]
        return np.concatenate([ring_edges(r) for r in rings]) if rings else None


def geometry_error(e: GeometryError) -> AppError:
    return AppError(422, e.code, "Das Gebäude kann so nicht berechnet werden.")


def ring_area(points: list[tuple[float, float]]) -> float:
    return sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(points, points[1:] + points[:1], strict=True)) / 2


def ensure_size(area: float) -> None:
    if area > MAX_ROOF_M2:
        raise AppError(422, "roof_too_large", "Das Dach ist größer als 10.000 m². Bitte planen Sie einen Teil davon.")


def ensure_fill_size(area: float) -> None:
    if area > MAX_FILL_M2:
        raise AppError(
            422, "area_too_large", "Diese Dachfläche ist zu groß für einen Vorschlag. Bitte zeichnen Sie den Bereich für die Module ein."
        )


def make_building(db: Session, b: ManualBuilding | OfficialBuildingIn) -> tuple[Building, list[dict[str, Any]]]:
    try:
        if isinstance(b, OfficialBuildingIn):
            building, near = lod2.make_building(db, b.id, b.height_offset, b.pitch_factor)
            return building, [{"roofs": [_ring(r) for r in n.roofs], "walls": [_ring(w) for w in n.walls], "use": n.use} for n in near]
        ensure_size(abs(ring_area(b.footprint)))
        return build_manual(b.footprint, b.roof, b.eave_height, b.pitch, b.azimuth, tuple(b.party_edges)), []
    except GeometryError as e:
        raise geometry_error(e) from e


def module_type(db: Session, code: str) -> tuple[ModuleType, CatalogItem]:
    item = db.scalar(select(CatalogItem).where(CatalogItem.code == code, CatalogItem.kind == "module"))
    if item is None:
        raise AppError(422, "unknown_module_type", "Dieser Modultyp ist nicht im Katalog.")
    d = item.data
    return ModuleType(d["width"], d["height"], d["watt_peak"]), item


def setback(db: Session, state: str) -> SetbackRule:
    return db.scalar(select(SetbackRule).where(SetbackRule.state == state)) or DEFAULT_RULE


def context(db: Session, p: DesignPayload) -> Context:
    building, neighbours = make_building(db, p.building)
    site = ""
    if isinstance(p.building, OfficialBuildingIn):
        ensure_location(db, p.building.id, p.location.lat, p.location.lon)
        site = hashlib.sha256(json.dumps([{"roofs": n["roofs"], "walls": n["walls"]} for n in neighbours]).encode()).hexdigest()
    mt, item = module_type(db, p.module_type)
    # The rules of the state: for a measured building we know it, whatever the browser sent.
    state = lod2.get(db, p.building.id).state if isinstance(p.building, OfficialBuildingIn) else p.location.state
    s = setback(db, state)
    return Context(
        building,
        mt,
        item,
        Rules(edge=s.edge_m, obstacle=s.obstacle_m, party_wall=s.party_wall_m),
        s,
        [RoofObstacle(o.id, o.face, o.kind, o.x, o.y, o.w, o.h, o.height) for o in p.roof_obstacles],
        [Module(m.id, m.face, m.x, m.y, m.rot, m.portrait, m.tilt) for m in p.modules],
        neighbours,
        site,
    )


def ensure_location(db: Session, building_id: str, lat: float, lon: float) -> None:
    """Weather and sun belong to the building; a design must not pair a building with another place."""
    b = lod2.get(db, building_id)
    x, y = lod2.utm(lat, lon)
    if math.hypot(b.x - x, b.y - y) > 250:
        raise AppError(422, "location_mismatch", "Standort und Gebäude passen nicht zusammen.")


def violations(c: Context) -> list[dict[str, str]]:
    known = {f.id for f in c.building.faces}
    out = [{"id": o.id, "code": "unknown_face"} for o in c.obstacles if o.face not in known]
    return out + [{"id": v.module, "code": v.code} for v in validate(c.building, c.obstacles, c.modules, c.module_type, c.rules)]


def ensure_on_sale(c: Context) -> None:
    """Old designs with a retired module can be opened, but not calculated again or offered."""
    if not c.item.is_active:
        raise AppError(422, "module_retired", "Dieses Modul bieten wir nicht mehr an. Bitte wählen Sie ein anderes.")


def ensure_valid(c: Context) -> float:
    """Refuse layouts that break a rule; returns the size in kWp."""
    if not c.modules:
        raise AppError(422, "no_modules", "Bitte platzieren Sie mindestens ein Modul.")
    found = violations(c)
    if found:
        raise AppError(422, "layout_invalid", "Einige Module verletzen die Abstandsregeln.", {"violations": found[:100]})
    kwp = len(c.modules) * c.module_type.watt_peak / 1000
    if kwp > MAX_KWP + 1e-9:
        raise AppError(422, "too_large", "Der Rechner ist auf 100 kWp begrenzt.", {"kwp": kwp})
    return kwp


def _ring(a: np.ndarray) -> list[list[float]]:
    return [[round(float(v), 4) for v in p] for p in a]


def _outline(geom: Any) -> list[list[list[float]]]:
    parts = getattr(geom, "geoms", [geom])
    return [_ring(np.asarray(g.exterior.coords)[:-1]) for g in parts if not g.is_empty and g.geom_type == "Polygon"]


def face_out(b: Building, f: Face, c: Context | None = None) -> dict[str, Any]:
    out = {
        "id": f.id,
        "polygon": _ring(f.polygon),
        "outline": _ring(f.to_uv(f.polygon)),
        "origin": _ring(f.origin[None])[0],
        "u": [float(x) for x in f.u],
        "v": [float(x) for x in f.v],
        "n": [float(x) for x in f.n],
        "pitch": round(f.pitch, 2),
        "azimuth": round(f.azimuth, 2),
        "area": round(f.area, 3),
        "flat": f.is_flat,
    }
    if c is not None:
        area = usable_area(b, f, c.obstacles, c.rules)
        out["usable"] = _outline(area)
        out["usable_area"] = round(area.area, 2)
    return out


def building_out(b: Building, neighbours: list[dict[str, Any]], c: Context | None = None) -> dict[str, Any]:
    return {
        "faces": [face_out(b, f, c) for f in b.faces],
        "walls": [_ring(w) for w in b.walls],
        "footprint": _ring(b.footprint),
        "height": round(b.height, 3),
        "neighbours": neighbours,
    }
