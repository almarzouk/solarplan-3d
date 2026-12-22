"""Official LoD2 building models: read CityGML tiles, store them compactly, turn them into engine buildings.

Coordinates are stored in millimetres relative to the building's own centre (UTM 32N) and ground height.
"""

from __future__ import annotations

import gzip
import hashlib
import json
import logging
import math
import zlib
from collections.abc import Iterator
from dataclasses import dataclass, replace
from functools import lru_cache
from pathlib import Path
from typing import IO, Any

import numpy as np
from pyproj import Proj, Transformer
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union
from solarengine.geometry import Building, build_from_surfaces, ring_edges
from sqlalchemy import select, text, update
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import OfficialBuilding

log = logging.getLogger("lod2")
UTM = "EPSG:25832"
BLDG = "{http://www.opengis.net/citygml/building/1.0}"
GML = "{http://www.opengis.net/gml}"
SEARCH_M = 45.0
NEIGHBOUR_M = 60.0
MAX_NEIGHBOURS = 40


@dataclass(frozen=True)
class Region:
    code: str
    name: str
    state: str
    tiles: tuple[tuple[int, int], ...]  # lower left corners in km
    url: str
    attribution: str
    licence_url: str
    wms: dict[str, str]


def _grid(e0: int, e1: int, n0: int, n1: int, step: int) -> tuple[tuple[int, int], ...]:
    return tuple((e, n) for e in range(e0, e1 + 1, step) for n in range(n0, n1 + 1, step))


REGIONS = {
    "bonn": Region(
        "bonn", "Bonn", "NW", _grid(358, 372, 5612, 5627, 1),
        "https://www.opengeodata.nrw.de/produkte/geobasis/3dg/lod2_gml/lod2_gml/LoD2_32_{e}_{n}_1_NW.gml",
        "Geobasis NRW, dl-de/zero-2-0", "https://www.govdata.de/dl-de/zero-2-0",
        {"url": "https://www.wms.nrw.de/geobasis/wms_nw_dop", "layer": "nw_dop_rgb"},
    ),
    "heidelberg": Region(
        "heidelberg", "Heidelberg", "BW", _grid(471, 485, 5466, 5480, 2),
        "https://opengeodata.lgl-bw.de/data/lod2/LoD2_32_{e}_{n}_2_bw.zip",
        "LGL-BW (2026) Datenlizenz Deutschland - Namensnennung - Version 2.0, www.lgl-bw.de", "https://www.govdata.de/dl-de/by-2-0",
        {"url": "https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_C", "layer": "IMAGES_DOP_20_RGB"},
    ),
}  # fmt: skip


# ---------------------------------------------------------------- reading the official files


def _rings(surface: Any) -> Iterator[tuple[np.ndarray, bool]]:
    for poly in surface.iter(f"{GML}Polygon"):
        pos = poly.find(f"{GML}exterior/{GML}LinearRing/{GML}posList")
        if pos is None or not pos.text:
            continue
        p = np.array(pos.text.split(), float).reshape(-1, 3)
        if len(p) > 1 and np.allclose(p[0], p[-1], atol=1e-4):
            p = p[:-1]
        keep = [i for i in range(len(p)) if np.linalg.norm(p[i] - p[i - 1]) > 1e-3]
        yield p[keep], poly.find(f"{GML}interior") is not None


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
            for ring, holed in _rings(s):
                if kind == "RoofSurface" and holed:
                    return None  # a roof around a hole cannot be described as one outline
                if len(ring) >= 3:
                    out.append(ring)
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
    }


def write_extract(region: Region, work: Path, out: Path) -> int:
    """Download all tiles of a region and write one compact file (JSON lines, gzip). Runs once, not on the server."""
    import io
    import zipfile

    import httpx

    seen: set[str] = set()
    missing = 0
    with gzip.open(out, "wt", encoding="utf-8") as f, httpx.Client(timeout=300, follow_redirects=True) as http:
        for i, (e, n) in enumerate(region.tiles):
            url = region.url.format(e=e, n=n)
            file = work / url.rsplit("/", 1)[1]
            if not file.exists():
                r = http.get(url)
                if r.status_code == 404:
                    missing += 1  # no building model there, for example outside the state
                    continue
                r.raise_for_status()
                file.write_bytes(r.content)
            streams: list[IO[bytes]] = []
            if file.suffix == ".zip":
                z = zipfile.ZipFile(file)
                streams = [io.BytesIO(z.read(name)) for name in z.namelist() if name.endswith(".gml")]
            else:
                streams = [file.open("rb")]
            for s in streams:
                for row in parse(s):
                    if row["id"] not in seen:
                        seen.add(row["id"])
                        f.write(json.dumps(row, separators=(",", ":")) + "\n")
            file.unlink()
            log.info("%s: tile %s of %s, %s buildings", region.code, i + 1, len(region.tiles), len(seen))
    log.info("%s: %s tiles do not exist", region.code, missing)
    return len(seen)


def load_extract(db: Session, region: Region, file: Path) -> int:
    """Load an extract. Old buildings stay for saved designs but are no longer offered."""
    from sqlalchemy.dialects.postgresql import insert

    db.execute(update(OfficialBuilding).where(OfficialBuilding.region == region.code).values(active=False))
    n = 0
    batch: list[dict[str, Any]] = []

    def flush() -> None:
        if batch:
            stmt = insert(OfficialBuilding).values(batch)
            db.execute(stmt.on_conflict_do_update(index_elements=["id"], set_={"active": True}))
            batch.clear()

    def rows() -> Iterator[dict[str, Any]]:
        if file.suffix == ".gml":
            with file.open("rb") as g:
                yield from parse(g)
        else:
            with gzip.open(file, "rt", encoding="utf-8") as f:
                yield from map(json.loads, f)

    for row in rows():
        row["data"] = zlib.compress(row["data"].encode(), 9)
        batch.append(row | {"region": region.code, "active": True})
        n += 1
        if len(batch) == 500:
            flush()
    flush()
    db.commit()
    db.execute(text("ANALYZE official_buildings"))
    db.commit()
    return n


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


def shape(b: OfficialBuilding, origin: tuple[float, float, float] | None = None) -> Shape:
    """Surfaces in true-north metres around `origin` (UTM x, y and ground height; default: the building itself)."""
    ox, oy, oz = origin or (b.x, b.y, b.ground)
    d = json.loads(zlib.decompress(b.data))
    move = np.array([b.x - ox, b.y - oy, b.ground - oz])

    def ring(v: list[int]) -> np.ndarray:
        return true_north(np.array(v, float).reshape(-1, 3) / 1000 + move, ox, oy)

    foot = true_north(np.array(d["f"], float).reshape(-1, 2) / 1000 + move[:2], ox, oy)
    return Shape([ring(r) for r in d["r"]], [ring(w) for w in d["w"]], foot)


def around(db: Session, x: float, y: float, radius: float, limit: int) -> list[OfficialBuilding]:
    o = OfficialBuilding
    rows = db.scalars(select(o).where(o.active, o.x.between(x - radius, x + radius), o.y.between(y - radius, y + radius)))
    return sorted(rows, key=lambda b: math.hypot(b.x - x, b.y - y))[:limit]


def covered(db: Session, x: float, y: float) -> bool:
    return bool(around(db, x, y, 400, 1))


def get(db: Session, building_id: str) -> OfficialBuilding:
    b = db.get(OfficialBuilding, building_id)
    if b is None:
        raise AppError(422, "unknown_building", "Dieses Gebäude ist nicht mehr im amtlichen Datenbestand.")
    return b


def party_edges(footprint: np.ndarray, others: list[np.ndarray]) -> tuple[int, ...]:
    """Edges where another building touches: at least a third of the edge lies within 25 cm of it."""
    near = [p for p in (Polygon(o).buffer(0) for o in others) if p.distance(Polygon(footprint).buffer(0)) < 0.25]
    if not near:
        return ()
    out = []
    for i, (a, b) in enumerate(ring_edges(footprint)):
        line = LineString([a, b])
        if line.length < 0.5:
            continue
        pts = [Point(line.interpolate(t, normalized=True)) for t in np.linspace(0.05, 0.95, 19)]
        if sum(any(p.distance(q) < 0.25 for p in near) for q in pts) >= 7:
            out.append(i)
    return tuple(out)


def make_building(db: Session, building_id: str, height_offset: float, pitch_factor: float) -> tuple[Building, list[Shape]]:
    b = get(db, building_id)
    own = shape(b)
    others = [n for n in around(db, b.x, b.y, NEIGHBOUR_M, MAX_NEIGHBOURS + 1) if n.id != b.id]
    near = [shape(n, (b.x, b.y, b.ground)) for n in others]
    built = build_from_surfaces(
        [r.tolist() for r in own.roofs], [w.tolist() for w in own.walls], [(float(p[0]), float(p[1])) for p in own.footprint],
        height_offset, pitch_factor,
    )  # fmt: skip
    return replace(built, party_edges=party_edges(built.footprint, [n.footprint for n in near])), near
