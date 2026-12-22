"""Horizon-based shading.

Everything that can cast a shadow stands on the ground or on the roof, so for each point the obstructed
part of the sky is described by one elevation angle per degree of azimuth. The horizon follows exactly
from the edges of the obstacles: a vertical plane through the point cuts each edge in one place.
Trees are spheres (crown) and treated as opaque down to the ground, which is the cautious assumption.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from .geometry import Building, box_corners, ring_edges
from .layout import Module, ModuleType, RoofObstacle, centre, corners, pose

AZ = np.arange(360.0)
NEAR_M = 6.0


@dataclass(frozen=True)
class Tree:
    x: float
    y: float
    height: float
    radius: float


@dataclass(frozen=True)
class Box:
    """Neighbouring building as a block, or any other box standing on the ground."""

    x: float
    y: float
    w: float
    d: float
    height: float
    rot: float = 0.0


def box_edges(b: Box) -> np.ndarray:
    c = box_corners(b.x, b.y, b.w, b.d, b.rot)
    return ring_edges(np.column_stack([c, np.full(4, b.height)]))


def chimney_edges(building: Building, o: RoofObstacle) -> np.ndarray:
    face = building.face(o.face)
    base = np.array(
        [[o.x - o.w / 2, o.y - o.h / 2], [o.x + o.w / 2, o.y - o.h / 2], [o.x + o.w / 2, o.y + o.h / 2], [o.x - o.w / 2, o.y + o.h / 2]]
    )
    ring = face.to_xyz(base)
    ring[:, 2] = face.to_xyz(np.array([[o.x, o.y]]))[0, 2] + o.height
    return ring_edges(ring)


def horizon(points: np.ndarray, edges: np.ndarray, trees: list[Tree] | None = None, az: np.ndarray = AZ) -> np.ndarray:
    """Obstruction elevation in degrees for every point (rows) and azimuth (columns); 0 = free horizon."""
    phi = np.radians(az)
    dirs = np.stack([np.sin(phi), np.cos(phi)])
    side = np.stack([np.cos(phi), -np.sin(phi)])
    out = np.zeros((len(points), len(az)), dtype="f4")
    for i, p in enumerate(points):
        if len(edges):
            e = edges[edges[:, :, 2].max(axis=1) > p[2] + 1e-3] - p
            if len(e):
                a, b = e[:, 0], e[:, 1]
                ca, cb = a[:, :2] @ side, b[:, :2] @ side
                with np.errstate(divide="ignore", invalid="ignore"):
                    t = np.nan_to_num(ca / (ca - cb), posinf=0.0, neginf=0.0)
                ra, rb = a[:, :2] @ dirs, b[:, :2] @ dirs
                r = ra + t * (rb - ra)
                z = a[:, 2:3] + t * (b[:, 2:3] - a[:, 2:3])
                hit = (ca * cb <= 0) & (np.abs(ca - cb) > 1e-12) & (r > 1e-3) & (z > 0)
                tan = np.where(hit, z / np.where(hit, r, 1.0), 0.0)
                out[i] = np.degrees(np.arctan(tan.max(axis=0)))
        for tree in trees or []:
            dx, dy = tree.x - p[0], tree.y - p[1]
            dist = math.hypot(dx, dy)
            zc = tree.height - tree.radius - p[2]
            along, across = dx * dirs[0] + dy * dirs[1], dx * side[0] + dy * side[1]
            r2 = tree.radius**2 - across**2
            hit = (r2 > 0) & ((along > 0) | (dist < tree.radius))
            cut = np.sqrt(np.maximum(r2, 0))
            d = np.hypot(along, zc)
            with np.errstate(divide="ignore", invalid="ignore"):
                top = np.degrees(np.arctan2(zc, along) + np.arcsin(np.clip(cut / np.maximum(d, 1e-9), 0, 1)))
            out[i] = np.maximum(out[i], np.where(hit, np.clip(top, 0, 90), 0))
    return out


def sky_view(hor: np.ndarray, normal: np.ndarray, az: np.ndarray = AZ) -> np.ndarray:
    """Share of the diffuse light a tilted surface still gets, relative to the same surface without obstacles."""
    el = np.radians(np.arange(1.0, 90.0, 2.0))
    phi = np.radians(az)
    cos_inc = (np.outer(np.cos(el), normal[0] * np.sin(phi) + normal[1] * np.cos(phi)) + normal[2] * np.sin(el)[:, None]).clip(min=0)
    weight = cos_inc * np.cos(el)[:, None]
    free = np.degrees(el)[None, :, None] > hor[:, None, :]
    return (weight * free).sum(axis=(1, 2)) / weight.sum()


@dataclass(frozen=True)
class ShadeModel:
    """Horizon at four points per module, and the diffuse share per module."""

    horizons: np.ndarray  # (modules, 4, 360)
    sky: np.ndarray  # (modules,)

    @property
    def clear(self) -> np.ndarray:
        """Modules nothing relevant can shade."""
        return (self.horizons.max(axis=(1, 2)) < 1.0) & (self.sky > 0.999)


def shade_model(
    building: Building,
    modules: list[Module],
    t: ModuleType,
    roof_obstacles: list[RoofObstacle],
    trees: list[Tree],
    boxes: list[Box],
    neighbour_edges: np.ndarray | None = None,
) -> ShadeModel:
    fixed = [chimney_edges(building, o) for o in roof_obstacles if o.kind == "chimney" and o.height > 0]
    fixed += [box_edges(b) for b in boxes]
    if neighbour_edges is not None and len(neighbour_edges):
        fixed.append(neighbour_edges)
    static = np.concatenate(fixed) if fixed else np.zeros((0, 2, 3))
    roof = {
        f.id: np.concatenate([ring_edges(g.polygon) for g in building.faces if g.id != f.id] or [np.zeros((0, 2, 3))])
        for f in building.faces
    }

    tilted = [m for m in modules if m.tilt > 0.5]
    tops, mids = {}, {}
    for m in tilted:
        c = corners(building.face(m.face), m, t)
        tops[m.id] = ring_edges(c)
        mids[m.id] = c.mean(axis=0)
    ids = list(tops)
    all_tops = np.array([tops[i] for i in ids]) if ids else np.zeros((0, 4, 2, 3))
    all_mids = np.array([mids[i] for i in ids]) if ids else np.zeros((0, 3))

    hor = np.zeros((len(modules), 4, 360), dtype="f4")
    sky = np.ones(len(modules))
    for k, m in enumerate(modules):
        face = building.face(m.face)
        w, slope, n = pose(face, m)
        mw, mh = (t.width, t.height) if m.portrait else (t.height, t.width)
        c = centre(face, m, t)
        pts = np.array([c + sx * mw / 4 * w + sy * mh / 4 * slope for sy in (-1, 1) for sx in (-1, 1)])
        edges = np.concatenate([static, roof[face.id]])
        if m.tilt > 0.5:
            near = np.hypot(*(all_mids - c)[:, :2].T) < NEAR_M
            near &= np.array([i != m.id for i in ids])
            edges = np.concatenate([edges, all_tops[near].reshape(-1, 2, 3)])
        hor[k] = horizon(pts, edges, trees)
        sky[k] = sky_view(hor[k], n).mean()
    return ShadeModel(hor, sky)


def beam_loss(model: ShadeModel, sun_azimuth: np.ndarray, sun_elevation: np.ndarray) -> np.ndarray:
    """Lost share of the direct light, (modules, time).

    Simplified and cautious electrical model: bypass diodes make a partly shaded module lose more than
    the shaded area, so the shaded share counts double (half shaded = no direct yield).
    """
    col = np.round(sun_azimuth).astype(int) % 360
    out = np.zeros((len(model.horizons), len(col)), dtype="f4")
    for k, h in enumerate(model.horizons):
        if h.max() > 0:
            shaded = (h[:, col] > sun_elevation).mean(axis=0)
            out[k] = np.minimum(1.0, 2.0 * shaded)
    return out
