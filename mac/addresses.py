"""Run in the api image: python - < addresses.py . Finds every address like a visitor would, loads its map tiles, reports the buildings there."""
import sys, time
from shapely.geometry import Point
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
        try:
            with session_scope() as db:
                items = geocoding.search(db, q)
            hits[i] = next((a for a in items if a["exact"]), items[0] if items else None)
            break
        except Exception as e:  # the search service is busy: wait and try again
            print("search", i, type(e).__name__, flush=True)
            time.sleep(20)
    if a := hits.get(i):
        with session_scope() as db:
            tiles.queue_area(db, a["lat"], a["lon"], 0)
    time.sleep(0.6)
print(f"searched after {time.monotonic() - START:.0f} s", flush=True)
while time.monotonic() - START < 2700:
    with session_scope() as db:
        left = db.scalar(select(func.count()).select_from(BuildingTile).where(BuildingTile.status.in_(("queued", "running"))))
    if not left:
        break
    time.sleep(5)
print(f"tiles ready after {time.monotonic() - START:.0f} s, left {left}", flush=True)


def around(db, x, y):
    """Own outline area, largest outline attached to it (directly or through others), size of that group, largest outline within 45 m and its distance."""
    near = [(d, lod2.outline(b, x, y).buffer(0)) for d, b in lod2._near(db, x, y, Point(0, 0), 60)]
    group, todo = {0}, [0]
    while todo:
        p = near[todo.pop()][1]
        for k, (_, q) in enumerate(near):
            if k not in group and p.distance(q) < 0.3:
                group.add(k)
                todo.append(k)
    big = max((t for t in near if t[0] <= 45), key=lambda t: t[1].area)
    return f"{near[0][1].area:.0f}/{max(near[k][1].area for k in group):.0f}/{len(group)}/{big[1].area:.0f}@{big[0]:.0f}"


slow, out = [], []
for i in range(1, len(ADDRESSES) + 1):
    a = hits.get(i)
    if a is None:
        out.append(f"{i}:x")
        continue
    x, y = lod2.utm(a["lat"], a["lon"])
    with session_scope() as db:
        near = lod2.at(db, x, y)
        if not near:
            out.append(f"{i}:{'e' if a['exact'] else 'a'}:-")
            continue
        away, b = near[0]
        t = time.monotonic()
        try:
            g, others = lod2.make_building(db, b.id, 0, 1)
            what = f"{sum(f.area for f in g.faces):.0f}:{len(g.faces)}:{max(f.pitch for f in g.faces):.0f}:{len(others)}"
        except GeometryError as e:
            what = e.code
        slow.append((round(time.monotonic() - t, 2), i))
        out.append(f"{i}:{'e' if a['exact'] else 'a'}:{away:.0f}:{b.height:.0f}:{what}:{around(db, x, y)}")
print("slowest buildings", sorted(slow, reverse=True)[:5])
with session_scope() as db:
    print("tiles", dict(db.execute(select(BuildingTile.status, func.count()).group_by(BuildingTile.status)).all()))
print("RESULT " + " ".join(out))
