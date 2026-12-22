"""Address search through Nominatim: only on request, from the server, cached, and at most one request per second."""

import hashlib
import threading
import time
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import AppError
from app.models import GeocodeCache

CACHE = timedelta(days=30)
_lock = threading.Lock()
_last = 0.0

STATES = {
    "baden-württemberg": "BW", "bayern": "BY", "berlin": "BE", "brandenburg": "BB", "bremen": "HB", "hamburg": "HH", "hessen": "HE",
    "mecklenburg-vorpommern": "MV", "niedersachsen": "NI", "nordrhein-westfalen": "NW", "rheinland-pfalz": "RP", "saarland": "SL",
    "sachsen": "SN", "sachsen-anhalt": "ST", "schleswig-holstein": "SH", "thüringen": "TH",
}  # fmt: skip


def search(db: Session, query: str) -> list[dict[str, Any]]:
    q = " ".join(query.lower().split())
    key = hashlib.sha256(q.encode()).hexdigest()
    hit = db.get(GeocodeCache, key)
    if hit and hit.fetched_at > datetime.now(UTC) - CACHE:
        return list(hit.results["items"])
    db.commit()  # gives the connection back while we wait for the service
    items = [_item(r) for r in _fetch(q)]
    db.merge(GeocodeCache(key=key, results={"items": items}, fetched_at=datetime.now(UTC)))
    db.commit()
    return items


def _fetch(q: str) -> list[dict[str, Any]]:
    global _last
    s = get_settings()
    if not _lock.acquire(timeout=3):
        raise AppError(503, "address_search_busy", "Die Adresssuche ist gerade ausgelastet. Bitte versuchen Sie es gleich noch einmal.")
    try:
        wait = _last + 1.1 - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        params: dict[str, str | int] = {"q": q, "format": "jsonv2", "countrycodes": "de", "addressdetails": 1, "limit": 5}
        r = httpx.get(
            s.geocoder_url, params=params, timeout=8, headers={"User-Agent": s.geocoder_user_agent, "Accept-Language": "de"}
        )  # fmt: skip
        r.raise_for_status()
        data = r.json()
    except (httpx.HTTPError, ValueError) as e:
        raise AppError(
            503, "address_search_down", "Die Adresssuche antwortet nicht. Wählen Sie einen Ort oder geben Sie Koordinaten ein."
        ) from e
    finally:
        _last = time.monotonic()
        _lock.release()
    return data if isinstance(data, list) else []


def _item(r: dict[str, Any]) -> dict[str, Any]:
    a = r.get("address") or {}
    street = " ".join(x for x in (a.get("road"), a.get("house_number")) if x)
    town = " ".join(x for x in (a.get("postcode"), a.get("city") or a.get("town") or a.get("village") or a.get("municipality")) if x)
    label = ", ".join(x for x in (street, town) if x) or str(r.get("display_name", ""))
    return {
        "label": label[:200],
        "lat": round(float(r["lat"]), 6),
        "lon": round(float(r["lon"]), 6),
        "state": STATES.get(str(a.get("state", a.get("city", ""))).lower(), ""),
        "exact": bool(a.get("house_number")),
    }
