"""PVGIS 5.3 hourly series: fetched on the server, reduced to four columns and cached per place."""

from __future__ import annotations

import io
import json
import logging
import math
import time
from pathlib import Path

import httpx
import numpy as np
from solarengine.irradiance import Weather
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import WeatherDataset

log = logging.getLogger("weather")
URL = "https://re.jrc.ec.europa.eu/api/v5_3/seriescalc"
GRID = 50  # cache cells of 0.02 degrees, about 1.5 to 2 km; the radiation data itself has a 5 km grid
_last_call = 0.0


class WeatherUnavailable(RuntimeError):
    pass


def get_weather(db: Session, lat: float, lon: float) -> Weather:
    s = get_settings()
    if s.weather_source == "fixture":
        return _fixture(lat, lon, Path(s.weather_fixture_dir))
    source = f"pvgis53-sarah3-{s.weather_first_year}-{s.weather_last_year}"
    key = (round(lat * GRID), round(lon * GRID))
    row = db.scalar(
        select(WeatherDataset).where(WeatherDataset.lat_key == key[0], WeatherDataset.lon_key == key[1], WeatherDataset.source == source)
    )
    if row is None:
        blob = _pack(_fetch(key[0] / GRID, key[1] / GRID, s.weather_first_year, s.weather_last_year))
        db.execute(insert(WeatherDataset).values(lat_key=key[0], lon_key=key[1], source=source, data=blob).on_conflict_do_nothing())
        db.commit()
    else:
        blob = row.data
    return _unpack(blob)


def _pack(w: Weather) -> bytes:
    out = io.BytesIO()
    head = json.dumps({"lat": w.latitude, "lon": w.longitude, "elevation": w.elevation, "first_year": w.first_year, "minute": w.minute})
    np.savez_compressed(
        out, head=np.array(head),
        beam=np.round(w.beam, 1).astype("f4"), diffuse=np.round(w.diffuse, 1).astype("f4"),
        temperature=np.round(w.temperature, 1).astype("f4"), wind=np.round(w.wind, 1).astype("f4"),
    )  # fmt: skip
    return out.getvalue()


def _unpack(blob: bytes) -> Weather:
    with np.load(io.BytesIO(blob), allow_pickle=False) as z:
        h = json.loads(str(z["head"]))
        return Weather(
            h["lat"], h["lon"], h["elevation"], h["first_year"], h["minute"], z["beam"], z["diffuse"], z["temperature"], z["wind"]
        )


def _fetch(lat: float, lon: float, first: int, last: int) -> Weather:
    global _last_call
    params: dict[str, str | int | float] = {
        "lat": lat, "lon": lon, "startyear": first, "endyear": last, "components": 1, "angle": 0, "usehorizon": 1, "outputformat": "csv",
    }  # fmt: skip
    for attempt in range(4):
        time.sleep(max(0.0, _last_call + 0.5 - time.monotonic()))  # far below the limit of 30 calls per second
        _last_call = time.monotonic()
        try:
            r = httpx.get(URL, params=params, timeout=90)
            if r.status_code == 200:
                return parse_csv(r.text, lat, lon, first)
            log.warning("PVGIS answered %s", r.status_code)
            if r.status_code == 400:
                break
        except (httpx.HTTPError, ValueError) as e:
            log.warning("PVGIS call failed: %s", type(e).__name__)
        time.sleep(2 * (attempt + 1))
    raise WeatherUnavailable("PVGIS is not available")


def parse_csv(text: str, lat: float, lon: float, first: int) -> Weather:
    lines = text.splitlines()
    elevation = float(next(x for x in lines if x.startswith("Elevation")).split(":")[1])
    start = next(i for i, x in enumerate(lines) if x.startswith("time,"))
    cols = {name: i for i, name in enumerate(lines[start].split(","))}
    end = next(i for i in range(start + 1, len(lines)) if not lines[i][:1].isdigit())
    body = lines[start + 1 : end]
    pick = [cols[c] for c in ("Gb(i)", "Gd(i)", "T2m", "WS10m")]
    a = np.loadtxt(body, delimiter=",", usecols=pick, dtype="f4")
    if len(a) < 8760 or not body[0].startswith(f"{first}0101:00") or not np.isfinite(a).all():
        raise ValueError("unexpected PVGIS series")
    return Weather(lat, lon, elevation, first, int(body[0][11:13]), a[:, 0], a[:, 1], a[:, 2], a[:, 3])


def _fixture(lat: float, lon: float, folder: Path) -> Weather:
    sites = json.loads((folder / "sites.json").read_text())
    name = min(sites, key=lambda n: math.hypot(sites[n]["lat"] - lat, (sites[n]["lon"] - lon) * 0.63))
    m = sites[name]
    with np.load(folder / f"{name}.npz") as z:
        return Weather(m["lat"], m["lon"], m["elevation"], m["years"][0], int(m["first"][-2:]), z["gb"], z["gd"], z["t2m"], z["ws"])
