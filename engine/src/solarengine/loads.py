"""Electricity demand in quarter-hour steps: households, businesses, meter files, heat pump and electric car."""

from __future__ import annotations

from dataclasses import dataclass
from functools import cache
from importlib import resources

import numpy as np
import pandas as pd

from .irradiance import STEPS, STEPS_PER_DAY

TZ = "Europe/Berlin"


@dataclass(frozen=True)
class LocalClock:
    """Local calendar for the UTC steps of one simulated year."""

    day: np.ndarray  # 0..364
    quarter: np.ndarray  # 0..95
    weekday: np.ndarray  # 0 = Monday
    new_year_weekday: int


def local_clock(times: pd.DatetimeIndex, year: int) -> LocalClock:
    t = times.tz_convert(TZ)
    cum = np.array([0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334])
    day = (cum[t.month.to_numpy() - 1] + t.day.to_numpy() - 1) % 365
    return LocalClock(day, (t.hour * 4 + t.minute // 15).to_numpy(), t.day_of_week.to_numpy(), pd.Timestamp(year, 1, 1).day_of_week)


@cache
def _households() -> dict[str, tuple[np.ndarray, int]]:
    with resources.files("solarengine").joinpath("data/households.npz").open("rb") as f, np.load(f) as d:
        return {k: (d[k].astype("f8"), int(d[f"{k}_weekday"])) for k in d.files if not k.endswith("_weekday")}


def household_names() -> list[str]:
    return sorted(_households())


def on_clock(series: np.ndarray, first_weekday: int, clock: LocalClock) -> np.ndarray:
    """Read a local-time year (365 x 96) for another calendar year, keeping weekdays in place."""
    shift = (clock.new_year_weekday - first_weekday + 3) % 7 - 3
    return series.reshape(365, STEPS_PER_DAY)[(clock.day + shift) % 365, clock.quarter]


def household(name: str, annual_kwh: float, clock: LocalClock) -> np.ndarray:
    """Average power (kW) per step. Measured household, scaled to the annual use."""
    series, weekday = _households()[name]
    return scale(on_clock(series, weekday, clock), annual_kwh)


def scale(shape: np.ndarray, annual_kwh: float) -> np.ndarray:
    total = shape.sum() / 4
    return shape * (annual_kwh / total) if total > 0 else np.zeros_like(shape)


@dataclass(frozen=True)
class OpeningHours:
    weekdays: tuple[int, ...] = (0, 1, 2, 3, 4)
    start: float = 7.0
    end: float = 17.0
    base_share: float = 0.25  # standby power relative to working-hours power


def business(annual_kwh: float, hours: OpeningHours, clock: LocalClock) -> np.ndarray:
    """Business demand from opening hours: a constant base, one-hour ramps and a lunch dip of 10 %."""
    h = (clock.quarter + 0.5) / 4
    active = np.clip(h - hours.start + 1, 0, 1) * np.clip(hours.end + 1 - h, 0, 1)
    active = active * np.where((h >= 12) & (h < 13), 0.9, 1.0)
    open_day = np.isin(clock.weekday, hours.weekdays)
    winter = 1 + 0.08 * np.cos(2 * np.pi * (clock.day - 15) / 365)  # lighting and heating auxiliaries
    return scale((hours.base_share + (1 - hours.base_share) * active * open_day) * winter, annual_kwh)


def metered(year_kwh: np.ndarray, first_weekday: int, clock: LocalClock) -> np.ndarray:
    """Average power (kW) from a meter file: 35,040 quarter-hour energies in local time starting on 1 January."""
    if len(year_kwh) != STEPS:
        raise ValueError(f"expected {STEPS} values")
    return on_clock(year_kwh, first_weekday, clock) * 4


@dataclass(frozen=True)
class HeatPump:
    heat_kwh: float  # annual heat demand including hot water
    seasonal_cop: float = 3.4  # Jahresarbeitszahl
    hot_water_share: float = 0.18
    heating_limit: float = 15.0  # no space heating above this outdoor temperature


def heat_pump(hp: HeatPump, temperature: np.ndarray, clock: LocalClock) -> np.ndarray:
    """Heat pump power (kW). Demand follows outdoor temperature, the COP drops when it is cold.

    The annual electricity is heat demand divided by the seasonal COP; temperature only decides when it is used.
    """
    smooth = np.convolve(
        np.pad(temperature, (STEPS_PER_DAY // 2, STEPS_PER_DAY // 2 - 1), mode="wrap"), np.ones(STEPS_PER_DAY) / STEPS_PER_DAY, "valid"
    )
    space = np.maximum(hp.heating_limit - smooth, 0)
    hour = clock.quarter / 4
    water = np.where(((hour >= 5) & (hour < 7)) | ((hour >= 17) & (hour < 19)), 1.0, 0.0)
    heat = space / max(space.sum(), 1e-9) * (1 - hp.hot_water_share) + water / water.sum() * hp.hot_water_share
    cop = np.clip(3.4 + 0.08 * (temperature - 5), 1.6, 5.5)
    return scale(heat / cop, hp.heat_kwh / hp.seasonal_cop)


@dataclass(frozen=True)
class ElectricCar:
    km_per_year: float
    kwh_per_100km: float = 19.0  # including charging losses
    charger_kw: float = 11.0
    home_share: float = 0.85  # rest is charged elsewhere
    solar_led: bool = False  # charge from surplus while the car is at home
    home_by_day: bool = False  # car usually at home on weekdays


def car_charging(car: ElectricCar, surplus: np.ndarray, clock: LocalClock) -> np.ndarray:
    """Charging power (kW), same shape as `surplus` (time, scenarios).

    The car needs the same energy every day. It is plugged in from 17:30 to 7:00, and by day at weekends
    (or always, if it stays at home). Solar-led charging takes the surplus of that day first; the rest
    is charged in the evening.
    """
    need = car.km_per_year / 100 * car.kwh_per_100km * car.home_share / 365
    out = np.zeros_like(surplus)
    day_free = np.ones(len(clock.quarter), bool) if car.home_by_day else clock.weekday >= 5
    n_days = len(surplus) // STEPS_PER_DAY
    max_e = car.charger_kw / 4
    evening = np.flatnonzero(clock.quarter == 70)
    for k in range(n_days):
        s = slice(k * STEPS_PER_DAY, (k + 1) * STEPS_PER_DAY)
        rest = np.full(surplus.shape[1], need)
        if car.solar_led:
            free = day_free[s] & (clock.quarter[s] >= 28) & (clock.quarter[s] < 70)
            avail = np.where(free[:, None], np.clip(surplus[s] / 4, 0, max_e), 0.0)
            avail[avail < 1.4 / 4] = 0.0  # chargers need at least 1.4 kW
            taken = np.minimum(avail.cumsum(axis=0), need)
            step = np.diff(taken, axis=0, prepend=np.zeros((1, surplus.shape[1])))
            out[s] += step * 4
            rest = need - taken[-1]
        start = evening[np.searchsorted(evening, s.start)] if evening[-1] >= s.start else s.start
        taken = np.minimum(np.arange(1, 25)[:, None] * max_e, rest)
        step = np.diff(taken, axis=0, prepend=np.zeros((1, surplus.shape[1])))
        idx = (start + np.arange(24)) % len(surplus)
        out[idx] += step * 4
    return out
