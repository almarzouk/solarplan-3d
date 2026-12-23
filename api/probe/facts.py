"""Facts about the survey files that the reader depends on: answers for missing tiles, structure, counts, borders. Prints to the log."""

import base64
import json
import logging
import math
import re
import sys
import tempfile
import time
import zipfile
import zlib
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import httpx
from app.models import OfficialBuilding
from app.services import lod2, tiles
from solarengine.geometry import GeometryError, build_from_surfaces

logging.getLogger("httpx").setLevel(logging.WARNING)
MISSING = ["NW-276-5825", "NI-340-5985", "NI-350-5985", "BW-387-5516"]
PLACES = {
    "NI-385-5820": "Lingen", "NI-384-5839": "Meppen", "NI-368-5810": "Nordhorn", "NI-434-5792": "Osnabrueck", "NI-393-5882": "Papenburg",
    "NW-388-5789": "Neuenkirchen", "NW-388-5788": "Neuenkirchen S", "NW-393-5793": "Rheine", "NW-405-5757": "Muenster",
    "BW-513-5402": "Stuttgart", "BW-477-5472": "Heidelberg", "NI-386-5820": "Lingen O",
}  # fmt: skip


def url(name):
    s, e, n = name.split("-")
    return tiles.SURVEYS[s].url.format(e=e, n=n)


def answer(name):
    with httpx.stream("GET", url(name), timeout=20) as r:
        head = next(r.iter_raw(700), b"")
        keep = {k: v for k, v in r.headers.items() if k in ("content-type", "content-encoding", "content-length", "last-modified", "server", "location")}
        print(f"MISSING? {name}: {r.status_code} {keep} {head[:300]!r}", flush=True)


def fetch(name):
    f = tempfile.TemporaryFile()
    t = time.monotonic()
    with httpx.stream("GET", url(name), timeout=60) as r:
        raw = 0
        for chunk in r.iter_bytes(1 << 18):
            f.write(chunk)
        raw = r.num_bytes_downloaded
        info = f"{r.status_code} {r.headers.get('content-type')} encoding {r.headers.get('content-encoding')} modified {r.headers.get('last-modified')}"
    f.seek(0)
    first = f.read(2)
    print(f"FETCH {name} {PLACES.get(name, '')}: {info}, {raw / 1e6:.1f} MB on the wire, {f.seek(0, 2) / 1e6:.1f} MB, first bytes {first!r}, {time.monotonic() - t:.1f} s", flush=True)
    f.seek(0)
    return f


def stats(name, f):
    t = time.monotonic()
    rows, text = [], b""
    for part in tiles._gml(f, url(name)):
        rows += list(lod2.parse(part))
    parsed = time.monotonic() - t
    f.seek(0)
    if url(name).endswith(".zip"):
        z = zipfile.ZipFile(f)
        print("ZIP", name, [(i.filename, i.file_size) for i in z.infolist()][:6])
        text = b"".join(z.read(i) for i in z.infolist() if i.filename.endswith(".gml"))
    else:
        text = f.read()
    n = len(re.findall(rb"<bldg:Building[\s>]", text))
    parts = len(re.findall(rb"<bldg:BuildingPart[\s>]", text))
    inside = len(re.findall(rb"<gml:interior>", text))
    engine, faces = Counter(), Counter()
    for r in rows:
        b = OfficialBuilding(**(r | {"data": zlib.compress(r["data"].encode(), 9), "tile_id": name, "active": True}))
        s = lod2.shape(b)
        try:
            g = build_from_surfaces([p.tolist() for p in s.roofs], [w.tolist() for w in s.walls], [(float(p[0]), float(p[1])) for p in s.footprint], 0, 1)
            engine["ok"] += 1
            faces[min(len(g.faces), 5)] += 1
        except GeometryError as e:
            engine[e.code] += 1
        except Exception as e:
            engine[type(e).__name__] += 1
    st, e, no = name.split("-")
    km = tiles.SURVEYS[st].km
    out = max((max(int(e) * 1000 - r["x"], r["x"] - (int(e) + km) * 1000, int(no) * 1000 - r["y"], r["y"] - (int(no) + km) * 1000) for r in rows), default=0)
    ids = len({r["id"] for r in rows})
    print(
        f"TILE {name} {PLACES.get(name, '')}: file has {n} buildings, {parts} parts, {inside} rings inside; read {len(rows)} ({ids} different) in {parsed:.1f} s;"
        f" engine {dict(engine)}; roof areas {dict(sorted(faces.items()))}; middle up to {out:.1f} m outside; heights {min((r['height'] for r in rows), default=0)} to {max((r['height'] for r in rows), default=0)}",
        flush=True,
    )
    return rows, text


def show(text, label):
    head = text[: text.find(b"<core:cityObjectMember")][:3500]
    one = re.search(rb"<core:cityObjectMember.*?</core:cityObjectMember>", text, re.S)
    print(f"HEADER {label}\n{head.decode()}\nFIRST BUILDING {label}\n{one.group(0).decode()[:7000] if one else 'none'}\nEND", flush=True)


def sample(rows, text):
    """A house with two roof areas and at least four close neighbours, as a small file for the tests."""
    members = {re.search(rb'<bldg:Building [^>]*gml:id="([^"]+)"', m).group(1).decode(): m for m in re.findall(rb"<core:cityObjectMember.*?</core:cityObjectMember>", text, re.S) if b"<bldg:Building " in m}
    best = None
    for r in rows:
        d = json.loads(r["data"])
        near = sorted((math.hypot(q["x"] - r["x"], q["y"] - r["y"]), q["source_id"]) for q in rows if q is not r)[:4]
        area = abs(sum(d["f"][i] * d["f"][(i + 3) % len(d["f"])] - d["f"][(i + 2) % len(d["f"])] * d["f"][i + 1] for i in range(0, len(d["f"]), 2))) / 2e6
        if len(d["r"]) == 2 and len(d["f"]) == 8 and 80 < area < 160 and near[-1][0] < 45 and (best is None or near[-1][0] < best[0]):
            best = (near[-1][0], r, [i for _, i in near], area)
    if best is None:
        print("SAMPLE none")
        return None
    _, house, ids, area = best
    head = text[: text.find(b"<core:cityObjectMember")]
    out = head + b"\n".join(members[i] for i in [house["source_id"], *ids]) + b"\n</core:CityModel>\n"
    print(f"SAMPLE house {house['source_id']} at {house['x']} {house['y']} ground {house['ground']} height {house['height']} area {area:.1f}, {len(out)} bytes")
    print("SAMPLE64 " + base64.b64encode(zlib.compress(out, 9)).decode(), flush=True)
    return house


def picture(state, x, y, label):
    s = tiles.SURVEYS[state]
    t = time.monotonic()
    img = tiles.aerial(s, x, y)
    print(f"AERIAL {label} at {x:.1f} {y:.1f}: {len(img) / 1000:.0f} KB, {time.monotonic() - t:.1f} s")
    tiles.AERIAL_PX = 512
    print(f"AERIAL64 {label} " + base64.b64encode(tiles.aerial(s, x, y)).decode(), flush=True)
    tiles.AERIAL_PX = 1024


def border():
    """Do both states deliver the same buildings where they meet?"""
    names = [(f"NW-{e}-{n}", f"NI-{e}-{n}") for e in (384, 388, 391) for n in (5796, 5797, 5798, 5799)]
    with ThreadPoolExecutor(6) as pool:
        got = dict(zip([n for p in names for n in p], pool.map(tiles._read, [n for p in names for n in p]), strict=True))
    for a, b in names:
        ra, rb = got[a], got[b]
        both = sum(any(math.hypot(p["x"] - q["x"], p["y"] - q["y"]) < 1 for q in rb or []) for p in ra or [])
        print(f"BORDER {a}: {None if ra is None else len(ra)}, {b}: {None if rb is None else len(rb)}, in both {both}", flush=True)


def main():
    for name in MISSING:
        try:
            answer(name)
        except Exception as e:
            print("MISSING?", name, type(e).__name__, e)
    with ThreadPoolExecutor(4) as pool:
        files = dict(zip(PLACES, pool.map(fetch, PLACES), strict=True))
    kept = {}
    for name, f in files.items():
        rows, text = stats(name, f)
        kept[name] = rows
        if name == "NI-385-5820":
            show(text, "NI")
            house = sample(rows, text)
        if name == "NW-388-5789":
            hall = max(rows, key=lambda r: abs(json.loads(r["data"])["f"][0]))
    a, b = kept["NI-385-5820"], kept["NI-386-5820"]
    print("NEIGHBOUR TILES same buildings:", len({r["source_id"] for r in a} & {r["source_id"] for r in b}))
    if house:
        picture("NI", house["x"], house["y"], "NI-sample")
    picture("NW", hall["x"], hall["y"], "NW-hall")
    print("HALL " + json.dumps({k: v for k, v in hall.items() if k != "id"}))
    border()


if __name__ == "__main__":
    sys.stdout.reconfigure(line_buffering=True)
    main()
