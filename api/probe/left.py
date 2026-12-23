"""Why the reader leaves buildings out: small ones, or something it cannot read? Counts only."""

import io
import tempfile
import zipfile
from collections import Counter
from concurrent.futures import ProcessPoolExecutor

import httpx
import numpy as np
from app.services import lod2, tiles
from lxml import etree
from shapely.geometry import Polygon
from shapely.ops import unary_union

B, G = lod2.BLDG, lod2.GML
TILES = [("NI", 384, 5839), ("NI", 368, 5810), ("NI", 434, 5792), ("NW", 393, 5793), ("NW", 405, 5757), ("BW", 513, 5402)]


def why(el):
    roofs = [r for s in el.iter(f"{B}RoofSurface") for r in lod2._rings(s)]
    ground = [r for s in el.iter(f"{B}GroundSurface") for r, _ in lod2._rings(s)]
    if not roofs or not ground:
        kinds = sorted({c.tag.split("}")[1] for c in el.iter() if isinstance(c.tag, str) and c.tag.startswith(B)})
        return f"no {'roof' if not roofs else 'ground'} surface: {kinds}", 0.0
    parts = [q for q in (Polygon(g[:, :2]).buffer(0) for g in ground) if q.area > 0.5]
    if not parts:
        return "ground under half a square metre", 0.0
    plan = unary_union([p.buffer(0.01, join_style="mitre") for p in parts]).buffer(-0.01, join_style="mitre")
    a = max(g.area for g in getattr(plan, "geoms", [plan]))
    return ("under 10 m2" if a < 10 else "other"), a


def one(t):
    state, e, n = t
    r = httpx.get(tiles.SURVEYS[state].url.format(e=e, n=n), timeout=120)
    r.raise_for_status()
    files = [io.BytesIO(r.content)]
    if r.content[:2] == b"PK":
        z = zipfile.ZipFile(files[0])
        files = [z.open(i) for i in z.infolist() if i.filename.endswith(".gml")]
    left, areas, total, kept, nested = Counter(), [], 0, 0, 0
    for f in files:
        for _, el in etree.iterparse(f, tag=f"{B}Building", resolve_entities=False, no_network=True):
            total += 1
            if el.getparent() is not None and el.getparent().tag.startswith(B):
                nested += 1
                continue
            if lod2._building(el):
                kept += 1
            else:
                reason, a = why(el)
                left[reason] += 1
                areas.append(a)
            el.clear()
    q = np.percentile(areas, [0, 25, 50, 75, 100]).round(1).tolist() if areas else []
    return f"{state}-{e}-{n}: {total} buildings, {nested} nested, {kept} kept, left out {dict(left)}, their areas {q}"


if __name__ == "__main__":
    with ProcessPoolExecutor() as pool:
        for line in pool.map(one, TILES):
            print("LEFT", line, flush=True)
