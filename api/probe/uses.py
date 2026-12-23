"""Does the survey say what a building is for, and does that fit our guess (wide and low = hall)? Counts only."""

import io
import json
import zipfile
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor

import httpx
import numpy as np
from app.services import lod2, tiles
from lxml import etree
from shapely.geometry import Polygon

B = lod2.BLDG
TILES = [("NI", 384, 5839), ("NI", 368, 5810), ("NI", 434, 5792), ("NI", 385, 5820), ("NI", 386, 5821), ("BW", 513, 5402), ("BW", 477, 5472), ("BW", 499, 5392), ("NW", 393, 5793), ("NW", 405, 5757)]


def one(t):
    state, e, n = t
    where, codes, big, parts, other = Counter(), Counter(), defaultdict(list), Counter(), Counter()
    try:
        r = httpx.get(tiles.SURVEYS[state].url.format(e=e, n=n), timeout=httpx.Timeout(120, connect=20))
        r.raise_for_status()
    except httpx.HTTPError as x:
        return f"{state}-{e}-{n}: {type(x).__name__}", codes, big
    files = [io.BytesIO(r.content)]
    if r.content[:2] == b"PK":
        z = zipfile.ZipFile(files[0])
        files = [z.open(i) for i in z.infolist() if i.filename.endswith(".gml")]
    for f in files:
        for _, el in etree.iterparse(f, tag=f"{B}Building", resolve_entities=False, no_network=True):
            if el.getparent() is not None and el.getparent().tag.startswith(B):
                continue
            own = [c.text for c in el.findall(f"{B}function")]
            inner = [c.text for c in el.iter(f"{B}function")][len(own):]
            where["building" if own else "only parts" if inner else "nowhere"] += 1
            if len(own) > 1:
                where["several"] += 1
            if inner:
                parts["same" if set(inner) == set(own) else "different"] += 1
            for c in el.iter(f"{B}usage", f"{B}class"):
                other[f"{c.tag.split('}')[1]} {c.text}"] += 1
            row = lod2._building(el)
            el.clear()
            code = (own or inner or ["none"])[0]
            codes[code] += 1
            if not row:
                continue
            d = json.loads(row["data"])
            area = Polygon(np.array(d["f"], float).reshape(-1, 2) / 1000).area
            if area > 400 and row["height"] < 15:
                gentle = total = 0.0
                for v in d["r"]:
                    a = lod2.newell(np.array(v, float).reshape(-1, 3) / 1000)
                    total += abs(a[2])
                    if np.degrees(np.arccos(min(1, abs(a[2]) / np.linalg.norm(a)))) < 22:
                        gentle += abs(a[2])
                big[code].append(gentle > 0.7 * total)
    return f"{state}-{e}-{n}: {dict(where)}, parts {dict(parts)}, other {dict(other.most_common(4))}", codes, big


if __name__ == "__main__":
    codes, big = defaultdict(Counter), defaultdict(lambda: defaultdict(list))
    with ProcessPoolExecutor() as pool:
        for t, (line, c, b) in zip(TILES, pool.map(one, TILES)):
            print("USE", line, flush=True)
            codes[t[0]].update(c)
            for k, v in b.items():
                big[t[0]][k] += v
    for s in codes:
        print("CODES", s, dict(codes[s].most_common(45)))
        print("LARGE AND LOW", s, {k: f"{len(v)}, gentle {sum(v)}" for k, v in sorted(big[s].items(), key=lambda t: -len(t[1]))})
