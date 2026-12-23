"""Read tiles from many places, build every roof and fill a sample of them. Prints whatever the engine does not take."""

import json
import logging
import sys
import tempfile
import time
import zlib
from collections import Counter
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from app.models import OfficialBuilding
from app.services import lod2, tiles
from lxml import etree
from shapely.geometry import Polygon
from solarengine.geometry import GeometryError, build_from_surfaces
from solarengine.layout import FillRequest, ModuleType, Rules, fill, usable_area, validate

logging.getLogger("httpx").setLevel(logging.WARNING)
PLACES = [
    (52.2405, 7.369), (52.277, 7.716), (52.093, 7.609), (52.213, 7.025), (52.077, 7.003), (52.148, 7.336), (52.173, 7.529), (52.187, 7.856), (52.207, 7.188),
    (52.298, 7.585), (51.945, 7.168), (51.831, 7.281), (51.838, 6.615), (50.940, 6.960), (51.514, 7.465),
    (52.693, 7.292), (52.793, 7.243), (52.600, 7.270), (52.673, 7.485), (52.850, 7.680), (52.843, 7.520), (52.303, 7.160), (52.322, 7.224), (52.323, 7.345),
    (52.367, 7.467), (52.486, 7.544), (52.967, 7.339), (52.640, 7.100), (52.847, 8.045), (52.375, 9.738), (53.140, 8.214), (49.009, 8.404),
]  # fmt: skip
TYPE = ModuleType(1.134, 1.762, 440)


def names():
    out = []
    for lat, lon in PLACES:
        x, y = lod2.utm(lat, lon)
        out += [n for s in tiles.SURVEYS.values() if (n := s.tile(x / 1000, y / 1000))]
    return sorted(set(out))


def why(el):
    roofs = [r for s in el.iter(f"{lod2.BLDG}RoofSurface") for r in lod2._rings(s)]
    ground = [r for s in el.iter(f"{lod2.BLDG}GroundSurface") for r, _ in lod2._rings(s) if len(r) >= 3]
    if any(h for _, h in roofs):
        return f"hole in roof, {sum(Polygon(g[:, :2]).buffer(0).area for g in ground):.0f} m2"
    if not roofs:
        return "no roof"
    if not ground:
        return "no ground"
    area = sum(Polygon(g[:, :2]).buffer(0).area for g in ground)
    return "under 10 m2" if area < 10.5 else f"other, {area:.0f} m2"


def one(name):
    s, e, n = name.split("-")
    url = tiles.SURVEYS[s].url.format(e=e, n=n)
    out = []
    with tempfile.TemporaryFile() as f:
        t = time.monotonic()
        if not tiles._download(url, f):
            return [f"MORE {name}: no such tile"]
        got = time.monotonic() - t
        f.seek(0)
        rows, dropped = [], Counter()
        for part in tiles._gml(f, url):
            for _, el in etree.iterparse(part, tag=f"{lod2.BLDG}Building", resolve_entities=False, no_network=True):
                if el.getparent() is not None and el.getparent().tag.startswith(lod2.BLDG):
                    continue
                row = lod2._building(el)
                if row:
                    rows.append(row)
                else:
                    dropped[why(el)] += 1
                el.clear()
    result, slow, area = Counter(), (0.0, ""), {}
    built = {}
    for r in rows:
        b = OfficialBuilding(**(r | {"data": zlib.compress(r["data"].encode(), 9), "tile_id": name, "active": True}))
        t = time.monotonic()
        try:
            s = lod2.shape(b)
            g = build_from_surfaces([p.tolist() for p in s.roofs], [w.tolist() for w in s.walls], [(float(p[0]), float(p[1])) for p in s.footprint], 0, 1)
            result["ok"] += 1
            built[r["source_id"]] = g
            area[r["source_id"]] = Polygon(g.footprint).area
        except GeometryError as x:
            result[x.code] += 1
            out.append(f"REFUSED {name} {r['source_id']} {x.code} height {r['height']} data {r['data'][:1500]}")
        except Exception as x:
            result[type(x).__name__] += 1
            out.append(f"FAILED {name} {r['source_id']} {type(x).__name__} {x} data {r['data']}")
        slow = max(slow, (time.monotonic() - t, r["source_id"]))
    order = sorted(area, key=lambda k: -area[k])
    chosen = [*order[:15], *order[15 :: max(1, len(order) // 45)]]
    fills, bad, slowfill = 0, Counter(), (0.0, "")
    for k in chosen:
        g = built[k]
        for face in g.faces[:8]:
            if face.area > 10_000:
                bad["face over 10000 m2"] += 1
                continue
            for mode in ("south", "eastwest") if face.is_flat else ("flush",):
                t = time.monotonic()
                try:
                    usable_area(g, face, [], Rules())
                    mods = fill(g, face, None, [], TYPE, Rules(), FillRequest(mode=mode, latitude=52.4))
                    fills += 1
                    v = validate(g, [], mods, TYPE, Rules())
                    if v:
                        bad[f"violation {v[0].code}"] += 1
                        out.append(f"VIOLATION {name} {k} {face.id} {mode} {v[0].code} {len(v)} of {len(mods)}")
                except Exception as x:
                    bad[type(x).__name__] += 1
                    out.append(f"FILL FAILED {name} {k} {face.id} {mode} {type(x).__name__} {x} outline {np.round(face.to_uv(face.polygon), 4).tolist()}")
                slowfill = max(slowfill, (time.monotonic() - t, f"{k} {face.area:.0f} m2 {mode}"))
    low = sum(r["height"] < 1.8 for r in rows)
    head = (
        f"MORE {name}: {len(rows)} buildings, download {got:.1f} s, dropped {dict(dropped.most_common(6))}, engine {dict(result)}, slowest roof {slow[0]:.2f} s {slow[1]},"
        f" {fills} fills, problems {dict(bad)}, slowest fill {slowfill[0]:.1f} s {slowfill[1]}, largest {area.get(order[0], 0):.0f} m2, under 1.8 m high {low}"
    )
    return [head, *out]


if __name__ == "__main__":
    print(len(names()), "tiles", names())
    json.dumps([])
    with ProcessPoolExecutor(4) as pool:
        for lines in pool.map(one, names()):
            print("\n".join(lines), flush=True)
    sys.exit(0)
