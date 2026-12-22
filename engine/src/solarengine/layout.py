"""Module layout: placement rules, validation and automatic filling. Everything happens in face coordinates (metres)."""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np
from shapely import STRtree
from shapely.affinity import rotate
from shapely.geometry import LineString, Polygon, box
from shapely.geometry.base import BaseGeometry
from shapely.ops import unary_union
from shapely.prepared import prep

from .geometry import Building, Face, GeometryError, uv_box

MOUNT_HEIGHT = 0.10  # module plane above the roof
TOL = 2e-3  # 2 mm: rounding in the browser must not turn a valid layout into an invalid one
EW_RIDGE_GAP = 0.05
EW_VALLEY_GAP = 0.35  # service aisle between east-west blocks


@dataclass(frozen=True)
class ModuleType:
    width: float
    height: float
    watt_peak: float
    gamma: float = -0.0029  # power temperature coefficient per kelvin, for display


@dataclass(frozen=True)
class Module:
    """Centre in face coordinates. `rot` turns the module in the face plane (degrees), `tilt` lifts it off a flat roof."""

    id: str
    face: str
    x: float
    y: float
    rot: float = 0.0
    portrait: bool = True
    tilt: float = 0.0


@dataclass(frozen=True)
class RoofObstacle:
    id: str
    face: str
    kind: str  # chimney | window | blocked
    x: float
    y: float
    w: float
    h: float  # extent up the slope
    height: float = 0.0  # above the roof, chimneys only


@dataclass(frozen=True)
class Rules:
    edge: float = 0.30  # distance to eave, verge and ridge
    obstacle: float = 0.20
    party_wall: float = 1.25  # distance to a shared wall with the neighbour
    gap: float = 0.02


@dataclass(frozen=True)
class Violation:
    module: str
    code: str  # outside | overlap | obstacle | tilt_on_pitched | unknown_face


@dataclass
class FillRequest:
    mode: str = "flush"  # flush | south | eastwest
    orientation: str = "auto"  # auto | portrait | landscape
    tilt: float = 13.0
    row_gap: float | None = None  # None = no mutual shading at winter solstice noon
    align: str = "building"  # building | compass
    max_modules: int | None = None
    prefix: str = "M"
    latitude: float = 51.0
    keep: list[Module] = field(default_factory=list)


def size(m: Module, t: ModuleType) -> tuple[float, float]:
    """Width and slope length in the roof plane (tilted modules cover less roof)."""
    w, h = (t.width, t.height) if m.portrait else (t.height, t.width)
    return w, h * math.cos(math.radians(m.tilt))


def footprint(m: Module, t: ModuleType) -> Polygon:
    w, h = size(m, t)
    p = uv_box(m.x, m.y, w, h)
    return rotate(p, m.rot, origin=(m.x, m.y)) if m.rot else p


def pose(face: Face, m: Module) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Unit vectors (width axis, slope axis, normal) of a module in world coordinates."""
    r, t = math.radians(m.rot), math.radians(m.tilt)
    w = math.cos(r) * face.u + math.sin(r) * face.v
    s = -math.sin(r) * face.u + math.cos(r) * face.v
    slope = math.cos(t) * s + math.sin(t) * face.n
    return w, slope, np.cross(w, slope)


def centre(face: Face, m: Module, t: ModuleType) -> np.ndarray:
    h = t.height if m.portrait else t.width
    return face.to_xyz(np.array([[m.x, m.y]]), MOUNT_HEIGHT + h / 2 * math.sin(math.radians(m.tilt)))[0]


def corners(face: Face, m: Module, t: ModuleType) -> np.ndarray:
    w, h = (t.width, t.height) if m.portrait else (t.height, t.width)
    c = centre(face, m, t)
    a, b, _ = pose(face, m)
    return np.array([c - a * w / 2 - b * h / 2, c + a * w / 2 - b * h / 2, c + a * w / 2 + b * h / 2, c - a * w / 2 + b * h / 2])


def orientation(face: Face, m: Module) -> tuple[float, float]:
    """Tilt and azimuth of the module surface."""
    n = pose(face, m)[2]
    tilt = math.degrees(math.acos(min(1.0, float(n[2]))))
    return tilt, math.degrees(math.atan2(n[0], n[1])) % 360 if tilt > 0.05 else 180.0


def usable_area(building: Building, face: Face, obstacles: list[RoofObstacle], rules: Rules) -> BaseGeometry:
    """Roof area that may carry modules after all distances are taken off."""
    area: BaseGeometry = face.outline.buffer(-rules.edge, join_style="mitre")
    k = len(building.footprint)
    for i in building.party_edges:
        if 0 <= i < k:
            a, b = building.footprint[i], building.footprint[(i + 1) % k]
            strip = LineString([a, b]).buffer(rules.party_wall, cap_style="square")
            area = area.difference(face.plan_to_uv(strip))
    blocked = [uv_box(o.x, o.y, o.w, o.h).buffer(rules.obstacle, join_style="mitre") for o in obstacles if o.face == face.id]
    return area.difference(unary_union(blocked)) if blocked else area


def validate(building: Building, obstacles: list[RoofObstacle], modules: list[Module], t: ModuleType, rules: Rules) -> list[Violation]:
    """All rule violations of a layout. An empty list means the layout may be simulated and saved."""
    out: list[Violation] = []
    by_face: dict[str, list[Module]] = {}
    for m in modules:
        by_face.setdefault(m.face, []).append(m)
    for face_id, items in by_face.items():
        try:
            face = building.face(face_id)
        except GeometryError:
            out += [Violation(m.id, "unknown_face") for m in items]
            continue
        allowed = usable_area(building, face, obstacles, rules).buffer(TOL)
        with_obstacles = prep(allowed)
        no_obstacles = prep(usable_area(building, face, [], rules).buffer(TOL))
        shapes = [footprint(m, t) for m in items]
        for m, p in zip(items, shapes, strict=True):
            if m.tilt > 0.5 and not face.is_flat:
                out.append(Violation(m.id, "tilt_on_pitched"))
            if not with_obstacles.contains(p):
                out.append(Violation(m.id, "obstacle" if no_obstacles.contains(p) else "outside"))
        tree = STRtree(shapes)
        seen: set[int] = set()
        for i, j in tree.query(shapes, predicate="intersects").T:
            if i < j and shapes[i].buffer(-TOL).intersects(shapes[j].buffer(-TOL)):
                seen |= {int(i), int(j)}
        out += [Violation(items[i].id, "overlap") for i in sorted(seen)]
    return out


def winter_row_gap(rise: float, latitude: float) -> float:
    """Free distance so a row does not shade the next one at noon on the winter solstice."""
    sun = max(8.0, 90.0 - latitude - 23.44)
    return rise / math.tan(math.radians(sun))


def fill(
    building: Building, face: Face, area: Polygon | None, obstacles: list[RoofObstacle], t: ModuleType, rules: Rules, req: FillRequest
) -> list[Module]:
    """Fill a roof face, or an area drawn on it, with as many modules as fit (or up to `max_modules`)."""
    region = usable_area(building, face, obstacles, rules)
    if area is not None:
        if not area.is_valid:
            raise GeometryError("invalid_area", "The drawn area crosses itself")
        region = region.intersection(area)
    if req.keep:
        region = region.difference(
            unary_union([footprint(m, t).buffer(rules.gap, join_style="mitre") for m in req.keep if m.face == face.id])
        )
    if region.is_empty:
        return []
    mode = req.mode if face.is_flat else "flush"
    options = [True, False] if req.orientation == "auto" else [req.orientation == "portrait"]
    if mode != "flush" and req.orientation == "auto":
        options = [False]  # flat-roof systems carry modules in landscape
    best: list[tuple[float, float, float]] = []
    best_portrait = True
    for portrait in options:
        placed = _fill_grid(region, face, t, portrait, mode, req, rules)
        if len(placed) > len(best):
            best, best_portrait = placed, portrait
    if req.max_modules is not None:
        best = best[: req.max_modules]
    tilt = 0.0 if mode == "flush" else req.tilt
    return [
        Module(f"{req.prefix}{i + 1}", face.id, round(x, 4), round(y, 4), rot, best_portrait, tilt) for i, (x, y, rot) in enumerate(best)
    ]


def _fill_grid(
    region: BaseGeometry, face: Face, t: ModuleType, portrait: bool, mode: str, req: FillRequest, rules: Rules
) -> list[tuple[float, float, float]]:
    w, full = (t.width, t.height) if portrait else (t.height, t.width)
    depth = full * math.cos(math.radians(req.tilt)) if mode != "flush" else full
    rise = full * math.sin(math.radians(req.tilt))
    turn = 0.0
    if mode == "south" and req.align == "compass":
        turn = (face.azimuth - 180.0 + 180) % 360 - 180
    elif mode == "eastwest":
        target = min((90.0, 270.0), key=lambda a: abs((face.azimuth - a + 180) % 360 - 180))
        exact = (face.azimuth - target + 180) % 360 - 180
        turn = exact if req.align == "compass" else round(exact / 90) * 90
    pivot = (0.0, 0.0)
    local = rotate(region, -turn, origin=pivot) if turn else region
    x0, y0, _x1, y1 = local.bounds
    if mode == "eastwest":
        block = 2 * depth + EW_RIDGE_GAP
        gap = EW_VALLEY_GAP if req.row_gap is None else req.row_gap
        rows = [(depth / 2, 0.0), (depth * 1.5 + EW_RIDGE_GAP, 180.0)]
    else:
        block = depth
        rows = [(depth / 2, 0.0)]
        gap = rules.gap if mode == "flush" else (winter_row_gap(rise, req.latitude) if req.row_gap is None else req.row_gap)
    step = block + gap
    n_rows = int((y1 - y0 + gap + EPS_FIT) // step)
    if n_rows < 1:
        return []
    slack = (y1 - y0) - (n_rows * step - gap)
    best: list[tuple[float, float, float]] = []
    # Extra start rows help on triangles and trapezoids, where the bottom rows are the longest.
    for start in np.unique(np.concatenate([np.linspace(0, max(slack, 0), 6), np.linspace(0, step, 12, endpoint=False)])):
        placed: list[tuple[float, float, float]] = []
        y = y0 + float(start)
        while y + block <= y1 + EPS_FIT:
            for x in _row(local, y, y + block, w, rules.gap, x0):
                placed += [(x, y + dy, r) for dy, r in rows]
            y += step
        if len(placed) > len(best):
            best = placed
    # Top row first: the upper roof is the least shaded, so a limited count starts there.
    best.sort(key=lambda p: (-round(p[1], 3), round(p[0], 3)))
    if not turn:
        return best
    c, s = math.cos(math.radians(turn)), math.sin(math.radians(turn))
    return [(x * c - y * s, x * s + y * c, r + turn) for x, y, r in best]


EPS_FIT = 1e-6


def _row(region: BaseGeometry, y0: float, y1: float, w: float, gap: float, grid_x: float) -> list[float]:
    """Centres of all modules of width w that fit in the horizontal strip y0..y1."""
    rx0, _, rx1, _ = region.bounds
    strip = box(rx0, y0 + 1e-5, rx1, y1 - 1e-5)
    missing = strip.difference(region)
    parts = [g for g in getattr(missing, "geoms", [missing]) if not g.is_empty and g.area > 1e-9]
    blocked = sorted((g.bounds[0], g.bounds[2]) for g in parts)
    free, cur = [], rx0
    for a, b in blocked:
        if a - cur >= w - EPS_FIT:
            free.append((cur, a))
        cur = max(cur, b)
    if rx1 - cur >= w - EPS_FIT:
        free.append((cur, rx1))
    step = w + gap
    xs: list[float] = []
    for a, b in free:
        n = int((b - a + gap + 1e-6) // step)
        # Keep columns aligned across rows when that costs no module, otherwise centre the row.
        first = grid_x + math.ceil((a - grid_x) / step - 1e-9) * step
        if first + n * step - gap > b + EPS_FIT:
            first = a + ((b - a) - (n * step - gap)) / 2
        xs += [first + i * step + w / 2 for i in range(n)]
    return xs
