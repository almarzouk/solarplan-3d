"""A piece of a business park for looking at it: buildings around a point, groups that touch each other, and aerial images. No names."""

import base64
import io
import json
import zlib

import httpx
from app.models import OfficialBuilding
from app.services import lod2, tiles

E, N, LAT, LON, R = 388, 5789, 52.2438, 7.36574, 330
s = tiles.SURVEYS["NW"]
r = httpx.get(s.url.format(e=E, n=N), timeout=120)
r.raise_for_status()
x0, y0 = lod2.utm(LAT, LON)
rows = [row for row in lod2.parse(io.BytesIO(r.content)) if abs(row["x"] - x0) < R and abs(row["y"] - y0) < R]
print("rows", len(rows))
blob = base64.b64encode(zlib.compress(json.dumps(rows, separators=(",", ":")).encode(), 9)).decode()
for i in range(0, len(blob), 4000):
    print("DISTRICT", i // 4000, blob[i : i + 4000])
b = [OfficialBuilding(**(q | {"data": zlib.compress(q["data"].encode(), 9), "tile_id": "NW-388-5789", "active": True})) for q in rows]
plan = [lod2.outline(q, x0, y0).buffer(0) for q in b]
left, groups = set(range(len(b))), []
while left:
    todo = [left.pop()]
    group = list(todo)
    while todo:
        p = plan[todo.pop()]
        for k in [k for k in left if p.distance(plan[k]) < 0.3]:
            left.discard(k)
            group.append(k)
            todo.append(k)
    groups.append(sorted(group, key=lambda k: -plan[k].area))
mixed = [g for g in groups if len(g) > 1 and plan[g[0]].area > 400 and 50 < plan[g[-1]].area < 260]
print("groups", len(groups), "with a hall and an annexe", len(mixed), "alone over 400 m2", sum(len(g) == 1 and plan[g[0]].area > 400 for g in groups))
shown = 0
for g in sorted(mixed, key=lambda g: plan[g[0]].centroid.distance(plan[g[0]].centroid)):
    small = b[g[-1]]
    lat, lon = lod2.latlon(small.x, small.y)
    print("GROUP", [round(plan[k].area) for k in g], [round(b[k].height, 1) for k in g], small.id, round(lat, 6), round(lon, 6))
    if shown < 3:
        big = b[g[0]]
        img = base64.b64encode(tiles.aerial(s, big.x, big.y, tiles.aerial_size(big))).decode()
        for i in range(0, len(img), 8000):
            print("AERIAL", big.id, i // 8000, img[i : i + 8000])
        shown += 1
