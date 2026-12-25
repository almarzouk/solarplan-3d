"""Official LoD2 building models: read CityGML tiles, store them compactly, turn them into engine buildings.

Coordinates are stored in millimetres relative to the building's own centre (UTM 32N) and ground height.
"""

from __future__ import annotations

import hashlib
import json
import math
import zlib
from collections.abc import Iterator
from dataclasses import dataclass, replace
from functools import lru_cache
from typing import IO, Any

import numpy as np
from pyproj import Proj, Transformer
from shapely import get_coordinates
from shapely.geometry import LineString, Point, Polygon
from shapely.geometry.base import BaseGeometry
from shapely.ops import split, unary_union
from solarengine.geometry import WALL_BELOW, Building, build_from_surfaces, newell, ring_edges
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import OfficialBuilding, Use

UTM = "EPSG:25832"
BLDG = "{http://www.opengis.net/citygml/building/1.0}"
GML = "{http://www.opengis.net/gml}"
SEARCH_M = 45.0
HALF_M = 100.0  # from the middle of the largest hall to its corner
NEIGHBOUR_M = 60.0  # from wall to wall
MAX_NEIGHBOURS = 40
TOUCH_M = 0.25  # neighbouring walls differ by some centimetres in the survey


# ---------------------------------------------------------------- reading the official files


def _rings(surface: Any) -> Iterator[tuple[np.ndarray, list[np.ndarray]]]:
    """Outline and openings of every polygon."""
    for poly in surface.iter(f"{GML}Polygon"):
        outer, holes = (
            [r for pos in poly.iterfind(f"{GML}{part}/{GML}LinearRing/{GML}posList") if len(r := _points(pos.text or "")) >= 3]
            for part in ("exterior", "interior")
        )
        if outer:
            yield outer[0], holes


def _points(text: str) -> np.ndarray:
    p = np.array(text.split(), float).reshape(-1, 3)
    if len(p) > 1 and np.allclose(p[0], p[-1], atol=1e-4):
        p = p[:-1]
    return p[[i for i in range(len(p)) if np.linalg.norm(p[i] - p[i - 1]) > 1e-3]]


def _pieces(ring: np.ndarray, holes: list[np.ndarray]) -> list[np.ndarray]:
    """A roof around a courtyard as pieces without an opening: it is cut through the middle of the courtyard.

    Lower Saxony writes the opening into the outline itself, there and back along the same line.
    """
    plan = Polygon(ring[:, :2], [h[:, :2] for h in holes])
    a = newell(ring)
    if (plan.is_valid and not holes) or abs(a[2]) < WALL_BELOW * np.linalg.norm(a):
        return [ring]
    todo, out = _polygons(plan.buffer(0)), []
    area = abs(a[2]) - sum(Polygon(h[:, :2]).area for h in holes)
    if abs(sum(p.area for p in todo) - area) > 0.02 * area:
        return [ring]  # crosses itself, the engine leaves it out
    middle, slope = ring.mean(axis=0), -a[:2] / a[2]
    while todo:
        p = todo.pop()
        if not p.interiors:
            xy = np.asarray(p.exterior.coords)[:-1]
            out.append(np.column_stack([xy, middle[2] + (xy - middle[:2]) @ slope]))
            continue
        hole = max((Polygon(h) for h in p.interiors), key=lambda h: h.area)
        box = np.asarray(hole.minimum_rotated_rectangle.exterior.coords)
        side = max(box[1] - box[0], box[2] - box[1], key=np.linalg.norm)
        c, far = np.array(hole.centroid.coords[0]), side / np.linalg.norm(side) * 2 * p.length
        todo += _polygons(split(p, LineString([c - far, c + far])))
    return out


def _polygons(geom: Any) -> list[Polygon]:
    return [g for g in getattr(geom, "geoms", [geom]) if isinstance(g, Polygon) and g.area > 0.05]


def parse(stream: IO[bytes]) -> Iterator[dict[str, Any]]:
    """Buildings of one CityGML tile. Parts belong to their building; memory stays flat for any file size."""
    from lxml import etree

    for _, el in etree.iterparse(stream, tag=f"{BLDG}Building", resolve_entities=False, no_network=True):
        if el.getparent() is not None and el.getparent().tag.startswith(BLDG):
            continue
        row = _building(el)
        el.clear()
        while el.getparent() is not None and el.getparent().getprevious() is not None:
            del el.getparent().getparent()[0]
        if row:
            yield row


def _building(el: Any) -> dict[str, Any] | None:
    surfaces: dict[str, list[np.ndarray]] = {"RoofSurface": [], "WallSurface": [], "GroundSurface": []}
    for kind, out in surfaces.items():
        for s in el.iter(f"{BLDG}{kind}"):
            for ring, holes in _rings(s):
                out += _pieces(ring, holes) if kind == "RoofSurface" else [ring]
    roofs, ground = surfaces["RoofSurface"], surfaces["GroundSurface"]
    if not roofs or not ground:
        return None
    parts = [q for q in (Polygon(g[:, :2]).buffer(0) for g in ground) if q.area > 0.5]
    if not parts:
        return None
    # Parts share walls that differ by a millimetre; close those gaps before joining them.
    plan = unary_union([p.buffer(0.01, join_style="mitre") for p in parts]).buffer(-0.01, join_style="mitre")
    if plan.geom_type != "Polygon":
        plan = max(plan.geoms, key=lambda g: g.area)
    plan = Polygon(plan.exterior).simplify(0.02)
    if plan.area < 10 or len(plan.exterior.coords) < 4:
        return None
    z0 = min(float(g[:, 2].min()) for g in ground)
    c = plan.centroid
    centre = np.array([round(c.x, 3), round(c.y, 3), z0])

    def mm(ring: np.ndarray) -> list[int]:
        return [int(v) for v in np.rint((ring - centre) * 1000).ravel()]

    foot = np.asarray(plan.exterior.coords)[:-1]
    shape = {
        "r": [mm(r) for r in roofs],
        "w": [mm(w) for w in surfaces["WallSurface"]],
        "f": [int(v) for v in np.rint((foot - centre[:2]) * 1000).ravel()],
    }
    data = json.dumps(shape, separators=(",", ":"))
    source_id = el.get(f"{GML}id") or ""
    return {
        "id": hashlib.sha256(f"{source_id}|{centre.tolist()}|{data}".encode()).hexdigest()[:20],
        "source_id": source_id[:60],
        "x": centre[0],
        "y": centre[1],
        "ground": round(z0, 3),
        "height": round(max(float(r[:, 2].max()) for r in roofs) - z0, 3),
        "data": data,
        "function": (el.findtext(f"{BLDG}function") or "").strip()[:12] or None,
    }


# ---------------------------------------------------------------- using them


@lru_cache
def _to_utm() -> Transformer:
    return Transformer.from_crs("EPSG:4326", UTM, always_xy=True)


@lru_cache
def _proj() -> Proj:
    return Proj(UTM)


def utm(lat: float, lon: float) -> tuple[float, float]:
    x, y = _to_utm().transform(lon, lat)
    return float(x), float(y)


def latlon(x: float, y: float) -> tuple[float, float]:
    lon, lat = _to_utm().transform(x, y, direction="INVERSE")
    return float(lat), float(lon)


def grid_factors(x: float, y: float) -> tuple[float, float]:
    """Meridian convergence (degrees; true azimuth = grid azimuth + convergence) and scale of the map grid."""
    lat, lon = latlon(x, y)
    f = _proj().get_factors(lon, lat)
    return float(f.meridian_convergence), float(f.meridional_scale)


def true_north(points: np.ndarray, x: float, y: float) -> np.ndarray:
    """Turn grid offsets into east/north metres on the ground."""
    gamma, k = grid_factors(x, y)
    a = math.radians(gamma)
    out = np.array(points, float)
    e, n = out[..., 0].copy(), out[..., 1].copy()
    out[..., 0] = (e * math.cos(a) + n * math.sin(a)) / k
    out[..., 1] = (n * math.cos(a) - e * math.sin(a)) / k
    return out


@dataclass(frozen=True)
class Shape:
    roofs: list[np.ndarray]
    walls: list[np.ndarray]
    footprint: np.ndarray
    use: Use | None


def shape(b: OfficialBuilding, origin: tuple[float, float, float] | None = None) -> Shape:
    """Surfaces in true-north metres around `origin` (UTM x, y and ground height; default: the building itself)."""
    ox, oy, oz = origin or (b.x, b.y, b.ground)
    d = json.loads(zlib.decompress(b.data))
    move = np.array([b.x - ox, b.y - oy, b.ground - oz])

    def ring(v: list[int]) -> np.ndarray:
        return true_north(np.array(v, float).reshape(-1, 3) / 1000 + move, ox, oy)

    foot = true_north(np.array(d["f"], float).reshape(-1, 2) / 1000 + move[:2], ox, oy)
    return Shape([ring(r) for r in d["r"]], [ring(w) for w in d["w"]], foot, b.use)


def around(db: Session, x: float, y: float, radius: float) -> list[OfficialBuilding]:
    o = OfficialBuilding
    rows = db.scalars(select(o).where(o.active, o.x.between(x - radius, x + radius), o.y.between(y - radius, y + radius)))
    return sorted(rows, key=lambda b: math.hypot(b.x - x, b.y - y))


def at(db: Session, x: float, y: float, limit: int = 40) -> list[tuple[float, OfficialBuilding]]:
    """Buildings within 45 m of a point, nearest first. For a hall the view reaches to its corners, up to 150 m."""
    found = _near(db, x, y, Point(0, 0), SEARCH_M)
    corners = max((_reach(outline(b, x, y)) for away, b in found if away < 5), default=0)
    if corners > SEARCH_M:
        found = _near(db, x, y, Point(0, 0), min(corners, 150))
    return found[:limit]


def _near(db: Session, x: float, y: float, place: BaseGeometry, within: float) -> list[tuple[float, OfficialBuilding]]:
    """Buildings by their distance from a place around (x, y). A hall counts from its wall, not from its middle."""
    found = [(outline(b, x, y).distance(place), b) for b in around(db, x, y, within + _reach(place) + HALF_M)]
    return sorted((t for t in found if t[0] <= within), key=lambda t: t[0])


def outline(b: OfficialBuilding, x: float, y: float) -> Polygon:
    """Outline in grid metres around a point."""
    return Polygon(np.array(json.loads(zlib.decompress(b.data))["f"], float).reshape(-1, 2) / 1000 + (b.x - x, b.y - y))


def premises(found: list[tuple[float, OfficialBuilding]], x: float, y: float) -> set[str]:
    """The first building and what leans against it. Buildings for work also count through each other: an office, its passage and the hall."""
    plans = {b.id: outline(b, x, y) for _, b in found}
    use = {b.id: b.use for _, b in found}
    first = next(iter(plans), None)
    out, todo = {first} if first else set(), [first] if first else []
    while todo:
        here = todo.pop()
        for i, plan in plans.items():
            if i not in out and (here == first or use[i] == "work") and plan.distance(plans[here]) < TOUCH_M:
                out.add(i)
                if use[i] == "work":
                    todo.append(i)
    return out


def reach(b: OfficialBuilding) -> float:
    """From the middle of a building to its farthest corner."""
    return _reach(outline(b, b.x, b.y))


def _reach(place: BaseGeometry) -> float:
    return float(np.hypot(*get_coordinates(place).T).max())


def get(db: Session, building_id: str) -> OfficialBuilding:
    b = db.get(OfficialBuilding, building_id)
    if b is None:
        raise AppError(422, "unknown_building", "Dieses Gebäude ist nicht mehr im amtlichen Datenbestand.")
    return b


def party_edges(footprint: np.ndarray, others: list[np.ndarray]) -> tuple[int, ...]:
    """Edges where another building touches: at least a third of the edge lies close to it."""
    near = [p for p in (Polygon(o).buffer(0) for o in others) if p.distance(Polygon(footprint).buffer(0)) < TOUCH_M]
    if not near:
        return ()
    out = []
    for i, (a, b) in enumerate(ring_edges(footprint)):
        line = LineString([a, b])
        if line.length < 0.5:
            continue
        pts = [Point(line.interpolate(t, normalized=True)) for t in np.linspace(0.05, 0.95, 19)]
        if sum(any(p.distance(q) < TOUCH_M for p in near) for q in pts) >= 7:
            out.append(i)
    return tuple(out)


def make_building(db: Session, building_id: str, height_offset: float, pitch_factor: float) -> tuple[Building, list[Shape]]:
    b = get(db, building_id)
    own = shape(b)
    others = [n for _, n in _near(db, b.x, b.y, outline(b, b.x, b.y), NEIGHBOUR_M) if n.id != b.id]
    near = [shape(n, (b.x, b.y, b.ground)) for n in others[:MAX_NEIGHBOURS]]
    built = build_from_surfaces(
        [r.tolist() for r in own.roofs], [w.tolist() for w in own.walls], [(float(p[0]), float(p[1])) for p in own.footprint],
        height_offset, pitch_factor,
    )  # fmt: skip
    return replace(built, party_edges=party_edges(built.footprint, [n.footprint for n in near])), near
