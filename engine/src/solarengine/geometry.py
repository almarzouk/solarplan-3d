"""Building geometry.

Coordinates are metres in a local frame: x = east, y = north, z = up, ground at z = 0.
Azimuths are degrees clockwise from north and name the direction a surface faces (downslope).
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np
from shapely.geometry import LineString, Polygon, box
from shapely.geometry.polygon import orient

FLAT_BELOW_DEG = 1.0
WALL_BELOW = 0.05  # upward part of the normal; less than that (steeper than 87 degrees) is a wall
EPS = 1e-6


class GeometryError(ValueError):
    """Raised when a building or layout cannot be represented; `code` is stable for translation."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class Face:
    """A planar roof surface with its own 2D frame: u runs along the eave, v up the slope, n points outward."""

    id: str
    polygon: np.ndarray  # (k, 3), counter-clockwise seen from outside
    origin: np.ndarray
    u: np.ndarray
    v: np.ndarray
    n: np.ndarray
    pitch: float
    azimuth: float
    area: float

    @property
    def is_flat(self) -> bool:
        return self.pitch < FLAT_BELOW_DEG

    @property
    def outline(self) -> Polygon:
        return Polygon(self.to_uv(self.polygon))

    def to_uv(self, pts: np.ndarray) -> np.ndarray:
        d = np.asarray(pts, float) - self.origin
        return np.column_stack([d @ self.u, d @ self.v])

    def to_xyz(self, uv: np.ndarray, offset: float = 0.0) -> np.ndarray:
        uv = np.atleast_2d(np.asarray(uv, float))
        return self.origin + uv[:, :1] * self.u + uv[:, 1:2] * self.v + offset * self.n

    def plan_to_uv(self, poly: Polygon) -> Polygon:
        """Map a polygon given in plan (x, y) onto the face plane."""
        m = np.array([[self.u[0], self.v[0]], [self.u[1], self.v[1]]])
        inv = np.linalg.inv(m)
        return Polygon((np.asarray(poly.exterior.coords) - self.origin[:2]) @ inv.T)


@dataclass(frozen=True)
class Building:
    faces: list[Face]
    walls: list[np.ndarray]
    footprint: np.ndarray  # (k, 2) counter-clockwise
    party_edges: tuple[int, ...] = ()
    height: float = 0.0
    meta: dict[str, float | str] = field(default_factory=dict)

    def face(self, face_id: str) -> Face:
        for f in self.faces:
            if f.id == face_id:
                return f
        raise GeometryError("unknown_face", f"Unknown roof face {face_id}")

    def edges(self) -> np.ndarray:
        """Roof edges as (n, 2, 3) segments; walls end at the roof so roof edges are enough for shading."""
        return np.concatenate([ring_edges(f.polygon) for f in self.faces])


def ring_edges(p: np.ndarray) -> np.ndarray:
    return np.stack([p, np.roll(p, -1, axis=0)], axis=1)


def newell(p: np.ndarray) -> np.ndarray:
    """Area vector of a planar polygon (length = area)."""
    q = np.roll(p, -1, axis=0)
    return 0.5 * np.cross(p - p[0], q - p[0]).sum(axis=0)


def direction(azimuth: float) -> np.ndarray:
    a = math.radians(azimuth)
    return np.array([math.sin(a), math.cos(a)])


def angle_diff(a: float, b: float) -> float:
    return abs((a - b + 180.0) % 360.0 - 180.0)


def flat_azimuth(poly: np.ndarray, near: float = 180.0) -> float:
    """Direction for the frame of a flat roof: the normal of its longest edge that is closest to `near`."""
    e = ring_edges(poly[:, :2].copy())
    d = e[:, 1] - e[:, 0]
    k = int(np.argmax(np.hypot(d[:, 0], d[:, 1])))
    base = math.degrees(math.atan2(d[k, 1], -d[k, 0]))  # normal of the edge
    return min(((base + 90 * i) % 360 for i in range(4)), key=lambda a: angle_diff(a, near))


def make_face(face_id: str, polygon: np.ndarray, flat_facing: float | None = None) -> Face:
    p = np.asarray(polygon, float)
    a = newell(p)
    area = float(np.linalg.norm(a))
    if area < 0.05:
        raise GeometryError("degenerate_face", "A roof face has no area")
    n = a / area
    if n[2] < 0:
        p, n = p[::-1], -n
    if n[2] < WALL_BELOW:
        raise GeometryError("vertical_face", "A vertical surface is a wall and not a roof")
    pitch = math.degrees(math.acos(min(1.0, n[2])))
    if pitch < FLAT_BELOW_DEG:
        azimuth = flat_facing if flat_facing is not None else flat_azimuth(p)
    else:
        azimuth = math.degrees(math.atan2(n[0], n[1])) % 360
    dx, dy = direction(azimuth)
    v = np.array([-dx, -dy, 0.0])
    v = v - (v @ n) * n
    v /= np.linalg.norm(v)
    u = np.cross(v, n)
    uv = np.column_stack([p @ u, p @ v])
    lo = uv.min(axis=0)
    plane = float(p.mean(axis=0) @ n)
    origin = lo[0] * u + lo[1] * v + plane * n
    return Face(face_id, p, origin, u, v, n, pitch, azimuth % 360, area)


def clean_footprint(points: list[tuple[float, float]] | np.ndarray) -> np.ndarray:
    poly = Polygon(points)
    if len(points) < 3 or not poly.is_valid or poly.area < 4:
        raise GeometryError("invalid_footprint", "The footprint must be a simple polygon of at least 4 square metres")
    return np.asarray(orient(poly, 1.0).exterior.coords)[:-1]


def _polys(geom: object) -> list[Polygon]:
    if isinstance(geom, Polygon):
        return [geom] if geom.area > 1e-4 else []
    return [g for g in getattr(geom, "geoms", []) if isinstance(g, Polygon) and g.area > 1e-4]


def _ring(poly: Polygon) -> np.ndarray:
    return np.asarray(orient(poly, 1.0).exterior.coords)[:-1]


def _walls(faces: list[Face], footprint: np.ndarray) -> list[np.ndarray]:
    outline = LineString(np.vstack([footprint, footprint[:1]]))
    walls = []
    for f in faces:
        for a, b in ring_edges(f.polygon):
            if np.hypot(*(a - b)[:2]) < 1e-4:
                continue
            mid = (a + b) / 2
            if all(outline.distance(_pt(q)) < 1e-4 for q in (a, mid, b)):
                walls.append(np.array([a, [a[0], a[1], 0.0], [b[0], b[1], 0.0], b]))
    return walls


def _pt(q: np.ndarray):  # type: ignore[no-untyped-def]
    from shapely.geometry import Point

    return Point(float(q[0]), float(q[1]))


def build_manual(
    footprint: list[tuple[float, float]],
    roof: str,
    eave_height: float,
    pitch: float = 0.0,
    azimuth: float = 180.0,
    party_edges: tuple[int, ...] = (),
) -> Building:
    """Roof faces and walls for a hand-drawn building (Satteldach, Walmdach, Pultdach, Flachdach)."""
    fp = clean_footprint(footprint)
    if roof == "flat":
        rings = [np.column_stack([fp, np.full(len(fp), eave_height)])]
    elif not 1 <= pitch <= 75:
        raise GeometryError("invalid_pitch", "The roof pitch must be between 1 and 75 degrees")
    elif roof == "mono":
        rings = [_mono(fp, eave_height, pitch, azimuth)]
    elif roof == "gable":
        rings = _gable(fp, eave_height, pitch, azimuth)
    elif roof == "hip":
        rings = _hip(fp, eave_height, pitch)
    else:
        raise GeometryError("unknown_roof", f"Unknown roof type {roof}")
    facing = azimuth % 360 if roof == "flat" else None
    faces = [make_face(f"R{i + 1}", r, facing) for i, r in enumerate(rings)]
    faces.sort(key=lambda f: (-round(f.area, 3), f.id))
    top = max(float(f.polygon[:, 2].max()) for f in faces)
    return Building(faces, _walls(faces, fp), fp, tuple(party_edges), top)


def _mono(fp: np.ndarray, eave: float, pitch: float, azimuth: float) -> np.ndarray:
    s = fp @ direction(azimuth)
    return np.column_stack([fp, eave + (s.max() - s) * math.tan(math.radians(pitch))])


def _gable(fp: np.ndarray, eave: float, pitch: float, azimuth: float) -> list[np.ndarray]:
    d = direction(azimuth)
    along = np.array([-d[1], d[0]])
    s = fp @ d
    mid, half = (s.max() + s.min()) / 2, (s.max() - s.min()) / 2
    t = math.tan(math.radians(pitch))
    big = 4 * (np.abs(fp).max() + half + 1)
    rings = []
    for sign in (1, -1):
        corners = [mid * d + a * along * big + b * sign * d * big for a, b in ((-1, 0), (1, 0), (1, 1), (-1, 1))]
        for part in _polys(Polygon(fp).intersection(Polygon(corners))):
            r = _ring(part)
            rings.append(np.column_stack([r, eave + (half - np.abs(r @ d - mid)) * t]))
    return rings


def _hip(fp: np.ndarray, eave: float, pitch: float) -> list[np.ndarray]:
    if len(fp) != 4:
        raise GeometryError("hip_needs_rectangle", "A hipped roof needs a rectangular footprint")
    e = np.roll(fp, -1, axis=0) - fp
    length = np.hypot(e[:, 0], e[:, 1])
    if any(abs(e[i] @ e[(i + 1) % 4]) > 0.02 * length[i] * length[(i + 1) % 4] for i in range(4)):
        raise GeometryError("hip_needs_rectangle", "A hipped roof needs a rectangular footprint")
    if length[0] < length[1]:
        fp = np.roll(fp, -1, axis=0)
        length = np.roll(length, -1)
    a, b, c, dd = fp
    long_dir, short_dir = (b - a) / length[0], (dd - a) / length[1]
    h = length[1] / 2
    top = eave + h * math.tan(math.radians(pitch))
    r1 = np.array([*(a + long_dir * h + short_dir * h), top])
    r2 = np.array([*(b - long_dir * h + short_dir * h), top])
    lift = [np.array([*p, eave]) for p in (a, b, c, dd)]
    if length[0] - length[1] < 0.02:
        return [np.array([lift[i], lift[(i + 1) % 4], r1]) for i in range(4)]
    return [
        np.array([lift[0], lift[1], r2, r1]),
        np.array([lift[2], lift[3], r1, r2]),
        np.array([lift[1], lift[2], r2]),
        np.array([lift[3], lift[0], r1]),
    ]


MERGE_ANGLE = 3.0
MERGE_OFFSET = 0.12


def merge_coplanar(rings: list[np.ndarray]) -> list[np.ndarray]:
    """Join neighbouring roof pieces that form one plane.

    Surveys split slightly warped roofs into triangles. Pieces are joined when their directions differ by less than
    3 degrees and no corner ends up more than 12 cm away from the common plane.
    """
    plans = [Polygon(r[:, :2]).buffer(0) for r in rings]
    normals = []
    for r in rings:
        a = newell(r)
        n = a / max(float(np.linalg.norm(a)), 1e-12)
        normals.append(n if n[2] >= 0 else -n)
    usable = {i for i, p in enumerate(plans) if normals[i][2] > 0.15 and isinstance(p, Polygon) and p.area > 1e-3}
    out = [rings[i] for i in range(len(rings)) if i not in usable]
    left = sorted(usable, key=lambda i: -plans[i].area)
    while left:
        group = [left.pop(0)]
        shape = plans[group[0]]
        ring = rings[group[0]]
        grown = True
        while grown:
            grown = False
            plane = _plane([rings[k] for k in group])
            n = np.array([-plane[0], -plane[1], 1.0])
            n /= np.linalg.norm(n)
            near = shape.buffer(0.01)
            for i in left:
                if math.degrees(math.acos(min(1.0, float(n @ normals[i])))) > MERGE_ANGLE:
                    continue
                if near.intersection(plans[i].boundary).length < 0.3:
                    continue
                points = [rings[k] for k in [*group, i]]
                plane = _plane(points)
                if max(float(np.abs(_height(plane, r) - r[:, 2]).max()) for r in points) > MERGE_OFFSET:
                    continue
                joined = (
                    shape.buffer(0.005, join_style="mitre")
                    .union(plans[i].buffer(0.005, join_style="mitre"))
                    .buffer(-0.005, join_style="mitre")
                )
                if (
                    not isinstance(joined, Polygon)
                    or joined.interiors
                    or abs(joined.area - shape.area - plans[i].area) > 0.005 * joined.area
                ):
                    continue
                group.append(i)
                left.remove(i)
                shape = joined
                corners = _ring(shape.simplify(0.01))
                ring = np.column_stack([corners, _height(plane, corners)])
                grown = True
                break
        out.append(ring)
    return out


def _plane(rings: list[np.ndarray]) -> np.ndarray:
    """Least-squares plane z = a x + b y + c through all corners."""
    p = np.concatenate(rings)
    return np.linalg.lstsq(np.column_stack([p[:, 0], p[:, 1], np.ones(len(p))]), p[:, 2], rcond=None)[0]


def _height(plane: np.ndarray, p: np.ndarray) -> np.ndarray:
    return p[:, 0] * plane[0] + p[:, 1] * plane[1] + plane[2]


def build_from_surfaces(
    roofs: list[list[list[float]]],
    walls: list[list[list[float]]],
    footprint: list[tuple[float, float]],
    height_offset: float = 0.0,
    pitch_factor: float = 1.0,
) -> Building:
    """Building from measured surfaces (official LoD2 model). Heights are relative to the ground.

    `height_offset` lifts the whole roof, `pitch_factor` scales the roof rise above the lowest eave, so
    visitors can correct a model without redrawing it.
    """
    low = min(p[2] for r in roofs for p in r)

    def fix(ring: list[list[float]]) -> np.ndarray:
        p = np.asarray(ring, float).copy()
        above = p[:, 2] > 0.05
        rise = np.maximum(p[:, 2] - low, 0)
        p[above, 2] = np.minimum(p[above, 2], low) + rise[above] * pitch_factor + height_offset
        return p

    faces, steps = [], []
    for i, r in enumerate(merge_coplanar([fix(r) for r in roofs])):
        try:
            f = make_face(f"R{i + 1}", r)
        except GeometryError as e:
            if e.code == "vertical_face":
                steps.append(r)  # a step between two roof areas
            continue  # slivers in the source data
        if f.outline.is_valid:
            faces.append(f)
    if not faces:
        raise GeometryError("no_roof", "The building model has no usable roof face")
    faces.sort(key=lambda f: (-round(f.area, 3), f.id))
    top = max(float(f.polygon[:, 2].max()) for f in faces)
    return Building(faces, [fix(w) for w in walls] + steps, clean_footprint(footprint), (), top)


def box_corners(x: float, y: float, w: float, d: float, rot: float) -> np.ndarray:
    """Plan corners of a rotated rectangle; rot is degrees counter-clockwise."""
    c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    local = np.array([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]])
    return local @ np.array([[c, s], [-s, c]]) + [x, y]


def uv_box(x: float, y: float, w: float, h: float) -> Polygon:
    return box(x - w / 2, y - h / 2, x + w / 2, y + h / 2)
