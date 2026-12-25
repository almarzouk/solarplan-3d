"""Open data of the state surveys: building models, fetched once per map tile when somebody asks for an address in it, and aerial images.

The table `building_tiles` is the queue for the worker. A visitor only ever picks a point on the map; host and file name are fixed here.
"""

from __future__ import annotations

import logging
import math
import tempfile
import time
import zipfile
import zlib
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from itertools import batched
from pathlib import Path
from typing import IO, Any, Literal

import httpx
from sqlalchemy import func, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.ratelimit import limiter
from app.models import BuildingTile, OfficialBuilding

from . import lod2

log = logging.getLogger("tiles")

Status = Literal["ready", "loading", "outside", "unavailable"]
MARGIN_KM = 0.12  # the own building stands up to 45 m from the address, its neighbours up to 60 m further
PATIENCE = timedelta(minutes=2)  # a visitor waits no longer than this, and a failed tile no shorter
RETRY = timedelta(hours=6)  # then the worker asks again without a visitor
RENEW = timedelta(days=365)
MAX_WAITING = 60
PER_VISITOR = 40  # new tiles in an hour
MAX_BYTES = 500_000_000
MAX_SECONDS = 90


@dataclass(frozen=True)
class Survey:
    """Open data of one state. Tiles are squares named after their lower left corner in kilometres (UTM 32N)."""

    state: str
    url: str
    km: int  # edge of a tile
    corner: tuple[int, int]  # one corner of the grid
    box: tuple[int, int, int, int]  # rough extent in kilometres: west, south, east, north; its north-west corner lies outside the state
    town: tuple[float, float]  # a place with buildings, for the check of the source
    credit: str
    licence_url: str
    wms: str
    layer: str

    def tile(self, x: float, y: float) -> str | None:
        """Name of the tile at a point given in kilometres."""
        west, south, east, north = self.box
        if not (west <= x <= east and south <= y <= north):
            return None
        e, n = (c + math.floor((v - c) / self.km) * self.km for v, c in zip((x, y), self.corner, strict=True))
        return f"{self.state}-{e}-{n}"

    def note(self, year: int) -> str:
        """The source note as the survey words it, with the year of the download."""
        return self.credit.format(year=year)


SURVEYS = {
    s.state: s
    for s in (
        Survey(
            "NW", "https://www.opengeodata.nrw.de/produkte/geobasis/3dg/lod2_gml/lod2_gml/LoD2_32_{e}_{n}_1_NW.gml",
            1, (0, 0), (276, 5574, 533, 5825), (393.6, 5793.4),
            "Geobasis NRW, dl-de/zero-2-0", "https://www.govdata.de/dl-de/zero-2-0",
            "https://www.wms.nrw.de/geobasis/wms_nw_dop", "nw_dop_rgb",
        ),
        Survey(
            "NI", "https://lod2.s3.eu-de.cloud-object-storage.appdomain.cloud/LoD2_32_{e}_{n}_1_ni.gml",
            1, (0, 0), (340, 5680, 682, 5985), (385.9, 5820.3),
            "© GeoBasis-DE/LGLN {year}, Daten geändert", "https://creativecommons.org/licenses/by/4.0/deed.de",
            "https://opendata.lgln.niedersachsen.de/doorman/noauth/dop_wms", "ni_dop20",
        ),
        Survey(
            "BW", "https://opengeodata.lgl-bw.de/data/lod2/LoD2_32_{e}_{n}_2_bw.zip",
            2, (1, 0), (387, 5264, 613, 5517), (477.6, 5473.3),
            "LGL-BW ({year}) Datenlizenz Deutschland - Namensnennung - Version 2.0, www.lgl-bw.de", "https://www.govdata.de/dl-de/by-2-0",
            "https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_C", "IMAGES_DOP_20_RGB",
        ),
    )
}  # fmt: skip


def credit(b: OfficialBuilding) -> str:
    return SURVEYS[b.state].note((b.tile.loaded_at or datetime.now(UTC)).year)


# ---------------------------------------------------------------- asking for tiles


def around(x: float, y: float) -> list[str]:
    """Tiles that can hold the building at a point (UTM metres) and its neighbours. Near a border these come from both states."""
    corners = [(x / 1000 + dx, y / 1000 + dy) for dx in (-MARGIN_KM, MARGIN_KM) for dy in (-MARGIN_KM, MARGIN_KM)]
    return sorted({name for s in SURVEYS.values() for c in corners if (name := s.tile(*c))})


def prepare(db: Session, x: float, y: float, visitor: str) -> Status:
    """Say whether the buildings around a point are here; ask the worker for missing tiles."""
    names, now = around(x, y), datetime.now(UTC)
    tiles = _known(db, names)
    wanted = [n for n in names if n not in tiles or _due(tiles[n], now)]
    if wanted and _room(db, visitor, len(wanted), now):
        _queue(db, wanted, now)
        if get_settings().jobs_inline:
            for n in wanted:
                load(db, n)
        tiles = _known(db, names)
    missing = [n for n in names if n not in tiles or tiles[n].loaded_at is None]
    if any(n in tiles and tiles[n].status in ("queued", "running") and tiles[n].requested_at > now - PATIENCE for n in missing):
        return "loading"
    if missing:
        return "unavailable"
    return "outside" if all(tiles[n].status == "absent" for n in names) else "ready"


def queue_area(db: Session, lat: float, lon: float, km: int) -> int:
    """Ask for all tiles within some kilometres of a place, for example before a presentation."""
    x, y = lod2.utm(lat, lon)
    steps = range(-km * 1000, km * 1000 + 1, 1000)
    names = {n for dx in steps for dy in steps for n in around(x + dx, y + dy)}
    known, now = _known(db, names), datetime.now(UTC)
    waiting = {n for n, t in known.items() if t.status in ("queued", "running")}
    new = sorted(n for n in names - waiting if n not in known or _due(known[n], now))
    if new:
        _queue(db, new, now - PATIENCE)  # nobody waits for these, so visitors come first
    return len(new)


def _known(db: Session, names: Iterable[str]) -> dict[str, BuildingTile]:
    rows = db.scalars(select(BuildingTile).where(BuildingTile.id.in_(names)).execution_options(populate_existing=True))
    return {t.id: t for t in rows}


def _due(t: BuildingTile, now: datetime) -> bool:
    return now - t.requested_at > (RENEW if t.status in ("done", "absent") else PATIENCE)


def _room(db: Session, visitor: str, n: int, now: datetime) -> bool:
    t = BuildingTile
    waiting = t.status.in_(("queued", "running")) & (t.requested_at > now - PATIENCE)
    stored, queued = db.execute(select(func.count().filter(t.status != "absent"), func.count().filter(waiting))).one()
    if stored >= get_settings().buildings_max_tiles:
        log.warning("BUILDINGS_MAX_TILES reached, no new tiles")
        return False
    return queued < MAX_WAITING and all(limiter.hit(f"tiles:{visitor}", PER_VISITOR, 3600) for _ in range(n))


def _queue(db: Session, names: list[str], now: datetime) -> None:
    asked = {"status": "queued", "requested_at": now}
    db.execute(insert(BuildingTile).values([{"id": n} | asked for n in names]).on_conflict_do_update(index_elements=["id"], set_=asked))
    db.commit()


# ---------------------------------------------------------------- fetching them, in the worker


def work(db: Session) -> bool:
    """Fetch the tile that was asked for last: who has waited for minutes has gone on without it. False when none waits.

    Failed tiles come up again after some hours, so that a visitor who comes back after an outage finds the buildings. So do those that were
    running when the worker was stopped.
    """
    name = db.execute(
        text(
            """
            UPDATE building_tiles SET status = 'running'
            WHERE id = (
                SELECT id FROM building_tiles WHERE status = 'queued' OR (status IN ('failed', 'running') AND requested_at < :retry)
                ORDER BY requested_at DESC LIMIT 1 FOR UPDATE SKIP LOCKED
            )
            RETURNING id
            """
        ),
        {"retry": datetime.now(UTC) - RETRY},
    ).scalar()
    db.commit()
    if name is None:
        return False
    load(db, name)
    return True


def load(db: Session, name: str) -> None:
    """Store the buildings of one tile. A survey that does not answer gets a second try; then the tile has to wait."""
    start, t = time.monotonic(), BuildingTile
    error: Exception | None = None
    for _ in range(2):
        try:
            rows = _read(name)
        except Exception as e:  # whatever is wrong with one file must not stop the queue
            log.warning("tile %s could not be read", name, exc_info=True)
            error = e
            continue
        _store(db, name, rows or [])
        db.execute(update(t).where(t.id == name).values(status="absent" if rows is None else "done", loaded_at=datetime.now(UTC)))
        log.info("tile %s: %s buildings in %.1f s", name, len(rows or []), time.monotonic() - start)
        break
    else:
        failed = t.id == name
        if isinstance(error, httpx.ConnectError | httpx.ConnectTimeout):
            # The whole survey is out of reach: who waits for other tiles of it shall hear that now, not after a try for each.
            failed |= t.id.startswith(name[:2]) & (t.status == "queued")
        db.execute(update(t).where(failed).values(status="failed", requested_at=datetime.now(UTC)))
    db.commit()


def _store(db: Session, name: str, rows: list[dict[str, Any]]) -> None:
    """New versions of a building are added, old ones are only hidden: saved designs keep the building they were made with."""
    b = OfficialBuilding
    db.execute(update(b).where(b.tile_id == name, b.active).values(active=False))
    for part in batched(rows, 500):
        stmt = insert(b).values([r | {"tile_id": name, "active": True} for r in part])
        db.execute(stmt.on_conflict_do_update(index_elements=["id"], set_={"active": True, "function": stmt.excluded.function}))


def _read(name: str) -> list[dict[str, Any]] | None:
    """The buildings of a tile, or None where the survey has no such tile."""
    state, e, n = name.split("-")
    url = SURVEYS[state].url.format(e=e, n=n)
    with tempfile.TemporaryFile() as file:
        if not _download(url, file):
            return None
        file.seek(0)
        found = {row["id"]: row | {"data": zlib.compress(row["data"].encode(), 9)} for part in _gml(file, url) for row in lod2.parse(part)}
    return list(found.values())


def _download(url: str, file: IO[bytes]) -> bool:
    s = get_settings()
    if s.buildings_source == "fixture":
        sample = Path(s.buildings_fixture_dir) / url.rsplit("/", 1)[1]
        if sample.exists():
            file.write(sample.read_bytes())
        return sample.exists()
    end = time.monotonic() + MAX_SECONDS
    with httpx.stream("GET", url, timeout=httpx.Timeout(15, connect=5)) as r:
        if r.status_code == 404:
            return False
        r.raise_for_status()
        for chunk in r.iter_bytes(1 << 18):
            file.write(chunk)
            if file.tell() > MAX_BYTES or time.monotonic() > end:
                raise ValueError("file too large or too slow")
    return True


def _gml(file: IO[bytes], url: str) -> Iterator[IO[bytes]]:
    if not url.endswith(".zip"):
        yield file
        return
    with zipfile.ZipFile(file) as z:
        parts = [i for i in z.infolist() if i.filename.endswith(".gml")]
        if sum(i.file_size for i in parts) > MAX_BYTES:
            raise ValueError("file too large")
        for i in parts:
            with z.open(i) as part:
                yield part


# ---------------------------------------------------------------- aerial images, and whether the sources still answer


def aerial_size(b: OfficialBuilding) -> int:
    """Edge of the image in metres: a house with its street, or a hall with the ground around it."""
    return min(400, max(100, 20 * math.ceil((2 * lod2.reach(b) + 50) / 20)))


def aerial(survey: Survey, x: float, y: float, size: int = 100) -> bytes:
    """Square image around a point (UTM metres), grid north on top."""
    h, px = size / 2, 1024 if size <= 200 else 2048
    params: dict[str, str | int] = {
        "SERVICE": "WMS", "VERSION": "1.3.0", "REQUEST": "GetMap", "LAYERS": survey.layer, "STYLES": "", "CRS": lod2.UTM,
        "BBOX": f"{x - h},{y - h},{x + h},{y + h}", "WIDTH": px, "HEIGHT": px, "FORMAT": "image/jpeg",
    }  # fmt: skip
    r = httpx.get(survey.wms, params=params, timeout=12)
    r.raise_for_status()
    if not r.headers.get("content-type", "").startswith("image/jpeg") or len(r.content) > 3_000_000:
        raise ValueError("not an image")
    return r.content


def check(survey: Survey) -> bool:
    """Ask a survey for a tile it has, for one it cannot have and for an aerial image."""
    west, _, _, north = survey.box
    town, sea = survey.tile(*survey.town), survey.tile(west, north)
    start = time.monotonic()
    try:
        here, nowhere = _read(town or ""), _read(sea or "")
        image = aerial(survey, survey.town[0] * 1000, survey.town[1] * 1000, 240)
    except Exception:
        log.exception("%s does not answer as expected", survey.state)
        return False
    log.info(
        "%s: %s buildings in %s, aerial image %s KB, %.1f s",
        town,
        len(here or []),
        survey.state,
        len(image) // 1000,
        time.monotonic() - start,
    )
    if nowhere is not None:
        log.error("%s should not exist", sea)
    return bool(here) and nowhere is None
