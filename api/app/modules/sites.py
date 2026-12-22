"""Real places: address search, official buildings around a point and aerial images. Nothing here stores who asked."""

import threading
from collections import OrderedDict
from datetime import UTC, datetime
from typing import Any

import httpx
from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import limit, optional_user, rate_key
from app.core.errors import AppError, not_found
from app.models import OfficialBuilding
from app.schemas import AddressIn, PlaceIn
from app.services import geocoding, lod2, tiles

router = APIRouter(prefix="/designer", tags=["sites"], dependencies=[Depends(optional_user)])
AERIAL_M = 100.0
AERIAL_PX = 1024
_images: OrderedDict[str, bytes] = OrderedDict()
_lock = threading.Lock()
_downloads = threading.BoundedSemaphore(4)


@router.post("/address-search", dependencies=[Depends(limit("address", lambda: 15))])
def address_search(body: AddressIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"items": geocoding.search(db, body.query), "attribution": "© OpenStreetMap"}


@router.post("/buildings", dependencies=[Depends(limit("buildings", lambda: 60))])
def buildings(body: PlaceIn, request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Buildings around a point, to pick one from. Coordinates are metres east and north of the point.

    While the status is `loading`, the data of the survey is on its way and the browser asks again.
    """
    x, y = lod2.utm(body.lat, body.lon)
    status = tiles.prepare(db, x, y, rate_key(request))
    found = [] if status == "loading" else lod2.at(db, x, y)
    items = []
    for away, b in found:
        s = lod2.shape(b, (x, y, b.ground))
        lat, lon = lod2.latlon(b.x, b.y)
        items.append(
            {
                "id": b.id,
                "footprint": [[round(float(v), 2) for v in p] for p in s.footprint],
                "roofs": [[[round(float(v), 2) for v in p[:2]] for p in r] for r in s.roofs],
                "height": round(b.height, 1),
                "distance": round(away, 1),
                "lat": round(lat, 6),
                "lon": round(lon, 6),
                "state": b.state,
            }
        )
    one_each = {b.state: b for _, b in found}.values()
    sources = [{"attribution": tiles.credit(b), "licence_url": tiles.SURVEYS[b.state].licence_url} for b in one_each]
    return {"status": "ready" if found else status, "items": items, "sources": sources}


def aerial_info(b: OfficialBuilding) -> dict[str, Any]:
    """How to lay the image on the ground: grid north differs from true north by `rotation` degrees."""
    gamma, k = lod2.grid_factors(b.x, b.y)
    return {
        "url": f"/api/v1/designer/aerial/{b.id}",
        "size": round(AERIAL_M / k, 3),
        "rotation": round(-gamma, 4),
        "attribution": tiles.SURVEYS[b.state].note(datetime.now(UTC).year),
    }


@router.get("/aerial/{building_id}", dependencies=[Depends(limit("aerial", lambda: 40))])
def aerial(building_id: str, db: Session = Depends(get_db)) -> Response:
    """Official aerial image around one known building. The address of the image service is fixed on our side."""
    b = db.get(OfficialBuilding, building_id)
    if b is None:
        raise not_found("Gebäude")
    with _lock:
        img = _images.get(b.id)
    if img is None:
        db.commit()  # gives the connection back while the image loads
        if not _downloads.acquire(timeout=3):
            raise AppError(503, "aerial_down", "Das Luftbild ist gerade nicht verfügbar.")
        try:
            img = _fetch(b)
        finally:
            _downloads.release()
        with _lock:
            _images[b.id] = img
            while len(_images) > 40:
                _images.popitem(last=False)
    return Response(img, media_type="image/jpeg", headers={"Cache-Control": "public, max-age=604800"})


def _fetch(b: OfficialBuilding) -> bytes:
    survey = tiles.SURVEYS[b.state]
    h = AERIAL_M / 2
    params: dict[str, str | int] = {
        "SERVICE": "WMS", "VERSION": "1.3.0", "REQUEST": "GetMap", "LAYERS": survey.layer, "STYLES": "", "CRS": lod2.UTM,
        "BBOX": f"{b.x - h},{b.y - h},{b.x + h},{b.y + h}", "WIDTH": AERIAL_PX, "HEIGHT": AERIAL_PX, "FORMAT": "image/jpeg",
    }  # fmt: skip
    try:
        r = httpx.get(survey.wms, params=params, timeout=12)
        r.raise_for_status()
    except httpx.HTTPError as e:
        raise AppError(503, "aerial_down", "Das Luftbild ist gerade nicht verfügbar.") from e
    if not r.headers.get("content-type", "").startswith("image/jpeg") or len(r.content) > 3_000_000:
        raise AppError(503, "aerial_down", "Das Luftbild ist gerade nicht verfügbar.")
    return r.content
