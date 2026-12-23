"""Old and new reader side by side on real tiles: same roofs where the old one worked, no refusals, faster."""

import logging
import tempfile
import time
import zlib
from collections import Counter
from concurrent.futures import ProcessPoolExecutor

import geometry_old
import lod2_old
import numpy as np
from app.models import OfficialBuilding
from app.services import lod2, tiles
from lxml import etree
from more import TYPE, names
from shapely.geometry import Polygon
from solarengine import geometry
from solarengine.layout import FillRequest, Rules, fill, validate

logging.getLogger("httpx").setLevel(logging.WARNING)
SHOW = {"DEBW_B0100019xSW", "DENW02AL10001Zov"}


def build(mod, row):
    b = OfficialBuilding(**(row | {"data": zlib.compress(row["data"].encode(), 9), "tile_id": "NW-0-0", "active": True}))
    s = lod2.shape(b)
    return mod.build_from_surfaces([p.tolist() for p in s.roofs], [w.tolist() for w in s.walls], [(float(p[0]), float(p[1])) for p in s.footprint], 0, 1)


def attempt(mod, row):
    t = time.monotonic()
    try:
        out = build(mod, row)
    except mod.GeometryError as e:
        out = e.code
    except Exception as e:
        out = type(e).__name__
    return out, time.monotonic() - t


def one(name):
    s, e, n = name.split("-")
    url = tiles.SURVEYS[s].url.format(e=e, n=n)
    c, lines, told, tnew, slow_old, slow_new = Counter(), [], 0.0, 0.0, (0.0, ""), (0.0, "")
    with tempfile.TemporaryFile() as f:
        if not tiles._download(url, f):
            return []
        f.seek(0)
        for part in tiles._gml(f, url):
            for _, el in etree.iterparse(part, tag=f"{lod2.BLDG}Building", resolve_entities=False, no_network=True):
                if el.getparent() is not None and el.getparent().tag.startswith(lod2.BLDG):
                    continue
                a, b = lod2_old._building(el), lod2._building(el)
                el.clear()
                if b is None:
                    c["not read"] += 1
                    continue
                new, t1 = attempt(geometry, b)
                tnew, slow_new = tnew + t1, max(slow_new, (t1, b["source_id"]))
                if b["source_id"] in SHOW:
                    lines.append(f"DATA {b['source_id']} {b['data']}")
                if isinstance(new, str):
                    c[f"new {new}"] += 1
                    lines.append(f"REFUSED {name} {b['source_id']} {new} height {b['height']} data {b['data'][:6000]}")
                    continue
                if a is None:
                    c["courtyard, new"] += 1
                    check(new, b, c, lines, name)
                    continue
                old, t0 = attempt(geometry_old, a)
                told, slow_old = told + t0, max(slow_old, (t0, a["source_id"]))
                if isinstance(old, str):
                    c[f"was {old}, now built"] += 1
                    check(new, b, c, lines, name)
                    continue
                if a["data"] != b["data"]:
                    c["other pieces"] += 1
                    lines.append(f"PIECES {name} {b['source_id']} {len(old.faces)} areas {sum(x.area for x in old.faces):.1f} m2 before, {len(new.faces)} areas {sum(x.area for x in new.faces):.1f} m2 now")
                    check(new, b, c, lines, name)
                    continue
                olds = {x.id: x for x in old.faces if x.pitch < 87.1}
                news = {x.id: x for x in new.faces}
                if len(olds) < len(old.faces):
                    c["steps are walls now"] += 1
                if olds.keys() != news.keys() or any(olds[k].polygon.shape != news[k].polygon.shape or not np.array_equal(olds[k].polygon, news[k].polygon) for k in olds):
                    c["DIFFERENT"] += 1
                    lines.append(f"DIFFERENT {name} {b['source_id']} {sorted(olds)} {sorted(news)}")
                else:
                    c["same"] += 1
    return [f"SAME {name}: {dict(c)}, old {told:.1f} s, new {tnew:.1f} s, slowest old {slow_old[0]:.2f} s, slowest new {slow_new[0]:.2f} s {slow_new[1]}", *lines]


def check(g, row, c, lines, name):
    """A roof that is new: its areas do not overlap and can be filled."""
    plans = [Polygon(x.polygon[:, :2]) for x in g.faces]
    total = sum(p.area for p in plans)
    foot = Polygon(g.footprint).area
    text = f"{name} {row['source_id']} {len(plans)} areas {total:.0f} m2, outline {foot:.0f} m2"
    if not all(p.is_valid for p in plans) or total > foot * 1.1 + 5:
        c["ODD"] += 1
        text = "ODD " + text
    for x in g.faces[:4]:
        mods = fill(g, x, None, [], TYPE, Rules(), FillRequest(mode="south" if x.is_flat else "flush", latitude=52.4))
        if validate(g, [], mods, TYPE, Rules()):
            c["ODD FILL"] += 1
    lines.append("NEW " + text)


if __name__ == "__main__":
    with ProcessPoolExecutor(4) as pool:
        for lines in pool.map(one, names()):
            print("\n".join(lines), flush=True)
