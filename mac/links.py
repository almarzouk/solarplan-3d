"""Run in the api image: python - < links.py . Which building does the link for a company open at every address, and how large is its roof?
Same steps as the page: exact address, buildings around it, the one within 5 m, or the largest hall on the same premises if that one is small."""
import time
from collections import Counter
from shapely.geometry import Polygon
from sqlalchemy import func, select
from app.core.db import session_scope
from app.models import BuildingTile
from app.services import geocoding, lod2, tiles
from solarengine.geometry import GeometryError

ADDRESSES = """@@LIST@@""".strip().split("\n")
START = time.monotonic()
hits = {}
for i, q in enumerate(ADDRESSES, 1):
    for attempt in range(3):
        t = time.monotonic()
        try:
            with session_scope() as db:
                hits[i] = next((a for a in geocoding.search(db, q) if a["exact"]), None)
            break
        except Exception as e:  # the search service is busy: wait and try again
            print("search", i, type(e).__name__, flush=True)
            time.sleep(20)
    if a := hits.get(i):
        with session_scope() as db:
            tiles.queue_area(db, a["lat"], a["lon"], 0)
    if time.monotonic() - t > 0.05:  # not remembered from the first round: one request per second at most
        time.sleep(1.1)
print(f"searched after {time.monotonic() - START:.0f} s", flush=True)
while time.monotonic() - START < 2700:
    with session_scope() as db:
        left = db.scalar(select(func.count()).select_from(BuildingTile).where(BuildingTile.status.in_(("queued", "running"))))
    if not left:
        break
    time.sleep(5)
print(f"tiles ready after {time.monotonic() - START:.0f} s, left {left}", flush=True)

out = []
for i in range(1, len(ADDRESSES) + 1):
    a = hits.get(i)
    if a is None:
        out.append(f"{i}:x")
        continue
    x, y = lod2.utm(a["lat"], a["lon"])
    with session_scope() as db:
        near = lod2.at(db, x, y)
        if not near or near[0][0] >= 5:
            out.append(f"{i}:-" + (f":{near[0][0]:.0f}" if near else ""))
            continue
        size = lambda b: Polygon(lod2.shape(b, (x, y, b.ground)).footprint).area
        first, together = near[0][1], lod2.premises(near, x, y)
        hall = lambda b: b.height < 15 and size(b) > 200 and (b.use or "work") == "work"
        behind = [b for _, b in near if b.id in together and size(b) > size(first) and hall(b)] if size(first) < 400 else []
        b = max(behind, key=size) if behind else first
        try:
            g, _ = lod2.make_building(db, b.id, 0, 1)
            roof = f"{sum(f.area for f in g.faces):.0f}:{max(f.pitch for f in g.faces):.0f}"
        except GeometryError as e:
            roof = e.code
        out.append(f"{i}:{'H' if behind else 'h' if hall(first) else 'b'}:{first.use or '?'}:{b.use or '?'}:{size(first):.0f}:{size(b):.0f}:{b.height:.0f}:{roof}")
print("RESULT " + " ".join(out))

with session_scope() as db:
    count = Counter(f"{t.id[:2]}:{t.status}" for t in db.scalars(select(BuildingTile)))
print("TILES", *(f"{k}:{n}" for k, n in sorted(count.items())))
