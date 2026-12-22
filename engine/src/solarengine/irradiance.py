"""Weather series, 15-minute interpolation, sun position and transposition to tilted surfaces."""

from __future__ import annotations

from dataclasses import dataclass
from functools import cached_property

import numpy as np
import pandas as pd
import pvlib

STEPS_PER_DAY = 96
STEPS = 365 * STEPS_PER_DAY


@dataclass(frozen=True)
class Weather:
    """Hourly PVGIS series (UTC): beam and diffuse irradiance on the horizontal, air temperature, wind."""

    latitude: float
    longitude: float
    elevation: float
    first_year: int
    minute: int  # PVGIS values are instantaneous at this minute of every hour
    beam: np.ndarray
    diffuse: np.ndarray
    temperature: np.ndarray
    wind: np.ndarray

    @cached_property
    def years(self) -> list[int]:
        n, y, out = len(self.beam), self.first_year, []
        while n > 0:
            out.append(y)
            n -= 8784 if pd.Timestamp(y, 1, 1).is_leap_year else 8760
            y += 1
        return out

    @cached_property
    def times(self) -> pd.DatetimeIndex:
        return pd.date_range(f"{self.first_year}-01-01 00:{self.minute:02d}", periods=len(self.beam), freq="h", tz="UTC")


@dataclass(frozen=True)
class QuarterYear:
    """One non-leap year in quarter-hour steps (35,040), step centres in UTC."""

    year: int
    times: pd.DatetimeIndex
    sun_azimuth: np.ndarray
    sun_zenith: np.ndarray
    dni: np.ndarray
    dhi: np.ndarray
    ghi: np.ndarray
    dni_extra: np.ndarray
    temperature: np.ndarray
    wind: np.ndarray


def sun_position(times: pd.DatetimeIndex, w: Weather) -> tuple[np.ndarray, np.ndarray]:
    sp = pvlib.solarposition.get_solarposition(times, w.latitude, w.longitude, altitude=w.elevation)
    return sp["azimuth"].to_numpy(), sp["apparent_zenith"].to_numpy()


def _through_clearness(x_new: np.ndarray, x: np.ndarray, value: np.ndarray, top: np.ndarray, top_new: np.ndarray) -> np.ndarray:
    """Interpolate irradiance via its ratio to extraterrestrial irradiance, which follows the sun between the hours."""
    ok = top > 30.0
    if not ok.any():
        return np.zeros_like(x_new)
    ratio = np.interp(x_new, x[ok], np.clip(value[ok] / top[ok], 0, 1.1))
    return ratio * np.maximum(top_new, 0)


def quarter_year(w: Weather, year: int) -> QuarterYear:
    hourly = w.times
    sel = np.flatnonzero((hourly >= pd.Timestamp(year - 1, 12, 31, tz="UTC")) & (hourly < pd.Timestamp(year + 1, 1, 2, tz="UTC")))
    h = hourly[sel]
    t = pd.date_range(
        f"{year}-01-01 00:07:30", periods=(366 if pd.Timestamp(year, 1, 1).is_leap_year else 365) * STEPS_PER_DAY, freq="15min", tz="UTC"
    )
    t = t[~((t.month == 2) & (t.day == 29))]
    x, x_new = h.as_unit("ns").asi8 / 3.6e12, t.as_unit("ns").asi8 / 3.6e12

    az, zen = sun_position(t, w)
    _, zen_h = sun_position(h, w)
    extra = np.asarray(pvlib.irradiance.get_extra_radiation(t), float)
    extra_h = np.asarray(pvlib.irradiance.get_extra_radiation(h), float)
    cos_z, cos_zh = np.cos(np.radians(zen)), np.cos(np.radians(zen_h))
    top, top_h = extra * np.maximum(cos_z, 0), extra_h * np.maximum(cos_zh, 0)
    beam = _through_clearness(x_new, x, w.beam[sel], top_h, top)
    diffuse = _through_clearness(x_new, x, w.diffuse[sel], top_h, top)
    up = zen < 89.0
    beam, diffuse = np.where(up, beam, 0.0), np.where(zen < 90, diffuse, 0.0)
    dni = np.where(up, np.minimum(beam / np.maximum(cos_z, 0.0175), extra), 0.0)
    return QuarterYear(
        year, t, az, zen, dni, diffuse, beam + diffuse, extra,
        np.interp(x_new, x, w.temperature[sel]), np.interp(x_new, x, w.wind[sel]),
    )  # fmt: skip


@dataclass(frozen=True)
class PlaneIrradiance:
    """Irradiance on a tilted plane after reflection losses, split by how shading acts on it (W/m2)."""

    direct: np.ndarray  # beam and circumsolar: blocked while the sun is hidden
    sky: np.ndarray  # isotropic and horizon diffuse: reduced by the lost sky view
    ground: np.ndarray


def plane_of_array(q: QuarterYear, tilt: float, azimuth: float, albedo: float = 0.2) -> PlaneIrradiance:
    aoi = np.asarray(pvlib.irradiance.aoi(tilt, azimuth, q.sun_zenith, q.sun_azimuth))
    airmass = pvlib.atmosphere.get_relative_airmass(np.minimum(q.sun_zenith, 89.9))
    d = pvlib.irradiance.perez(tilt, azimuth, q.dhi, q.dni, q.dni_extra, q.sun_zenith, q.sun_azimuth, airmass, return_components=True)
    circ = np.nan_to_num(np.asarray(d["poa_circumsolar"], float)).clip(min=0)
    sky = np.nan_to_num(np.asarray(d["poa_isotropic"], float) + np.asarray(d["poa_horizon"], float)).clip(min=0)
    beam = q.dni * np.cos(np.radians(aoi)).clip(min=0)
    ground = q.ghi * albedo * (1 - np.cos(np.radians(tilt))) / 2
    iam_diffuse = pvlib.iam.martin_ruiz_diffuse(tilt)
    iam = np.nan_to_num(np.asarray(pvlib.iam.martin_ruiz(aoi)))
    return PlaneIrradiance((beam + circ) * iam, sky * float(iam_diffuse["sky"]), ground * float(iam_diffuse["ground"]))
