"""Read quarter-hour meter files (Lastgang, CSV) and bring them onto one calendar year in local time."""

from __future__ import annotations

import re
import zlib
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from itertools import pairwise

import numpy as np

from app.core.errors import AppError

MAX_BYTES = 4_000_000
MAX_LINES = 80_000
MAX_LINE = 1000  # characters
STEPS = 35_040
STEP = timedelta(minutes=15)
FORMATS = ("%d.%m.%Y %H:%M", "%d.%m.%Y %H:%M:%S", "%d.%m.%y %H:%M", "%Y-%m-%d %H:%M", "%Y-%m-%d %H:%M:%S")
NUMBER = re.compile(r"^[+-]?\d{1,3}(\.\d{3})+(,\d+)?$|^[+-]?\d+(,\d+)?$|^[+-]?\d+(\.\d+)?$")


@dataclass(frozen=True)
class Meter:
    values: np.ndarray  # 35,040 energies in kWh, local time, starting on 1 January
    first_weekday: int
    annual_kwh: float
    peak_kw: float
    first: datetime
    last: datetime
    filled: int  # quarter-hours that were missing and taken from the week before


def _bad(code: str, detail: str, **extra: object) -> AppError:
    return AppError(422, code, detail, dict(extra))


def number(s: str, comma: bool) -> float:
    """`comma`: the file writes decimals with a comma, so a dot separates thousands ("1.234" is 1234)."""
    s = s.strip().replace("\u00a0", "")
    if not NUMBER.match(s):
        raise ValueError(s)
    if comma or s.count(".") > 1:
        s = s.replace(".", "").replace(",", ".")
    return float(s)


def _time(s: str, fmt: str | None) -> tuple[datetime, str]:
    s = re.sub(r"(Z|[+-]\d\d:?\d\d)$", "", s.strip().strip('"').replace("T", " ")) if ":" in s else s.strip()
    for f in (fmt,) if fmt else FORMATS:
        try:
            # 24:00 is a common way to write the end of a day
            if s.endswith(("24:00", "24:00:00")):
                return datetime.strptime(s.replace("24:00", "00:00"), f) + timedelta(days=1), f
            return datetime.strptime(s, f), f
        except ValueError:
            continue
    raise ValueError(s)


def parse(raw: bytes, unit: str) -> Meter:
    """`unit` is what the file holds per quarter-hour: average power (kw) or energy (kwh)."""
    if len(raw) > MAX_BYTES:
        raise _bad("meter_too_large", "Die Datei ist größer als 4 MB.")
    try:
        content = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        content = raw.decode("latin-1")
    if "\x00" in content:
        raise _bad("meter_not_csv", "Das ist keine CSV-Datei.")
    content = content.replace("\r\n", "\n").replace("\r", "\n")
    if content.count("\n") > MAX_LINES:
        raise _bad("meter_too_long", "Die Datei hat zu viele Zeilen.")
    lines = content.split("\n")
    if max(map(len, lines)) > MAX_LINE:
        raise _bad("meter_not_csv", "Das ist keine CSV-Datei.")
    sample = "\n".join(lines[:50])
    sep = max((";", "\t", ","), key=sample.count)
    if sample.count(sep) == 0:
        raise _bad("meter_not_csv", "Das ist keine CSV-Datei.")

    comma = sep != "," and any(re.search(r"\d,\d", line) for line in lines)
    times: list[datetime] = []
    values: list[float] = []
    fmt: str | None = None
    for no, line in enumerate(lines, 1):
        cells = [c.strip().strip('"') for c in line.split(sep, 20)]
        if not any(cells):
            continue
        try:
            joined = len(cells) >= 3 and ":" not in cells[0]  # date and time in separate columns
            t, fmt = _time(f"{cells[0]} {cells[1]}" if joined else cells[0], fmt)
            rest = [c for c in cells[2 if joined else 1 :] if c and ":" not in c]
            v = number(rest[0], comma)
        except (ValueError, IndexError) as e:
            if not times and no <= 20:
                continue  # header lines
            raise _bad("meter_bad_line", f"Zeile {no} ist nicht lesbar.", line=no) from e
        if v < 0 or v > 100_000:
            raise _bad("meter_bad_value", f"Zeile {no}: Der Wert ist negativ oder zu groß.", line=no)
        times.append(t)
        values.append(v)
    return _to_year(times, np.array(values), 0.25 if unit == "kw" else 1.0)


def _to_year(times: list[datetime], values: np.ndarray, factor: float) -> Meter:
    if len(times) < STEPS * 0.95:
        raise _bad("meter_too_short", "Die Datei muss ein ganzes Jahr in 15-Minuten-Werten enthalten.", values=len(times))
    steps = [b - a for a, b in pairwise(times[:200])]
    if sorted(steps)[len(steps) // 2] != STEP:
        raise _bad("meter_wrong_step", "Die Werte müssen im 15-Minuten-Abstand vorliegen.")
    if (times[0].hour, times[0].minute) == (0, 15):
        times = [t - STEP for t in times]  # stamped at the end of the interval
    if any(t.minute % 15 or t.second for t in times):
        raise _bad("meter_wrong_step", "Die Werte müssen im 15-Minuten-Abstand vorliegen.")
    first, last = min(times), max(times)
    if last - first > timedelta(days=367):
        raise _bad("meter_too_long", "Die Datei enthält mehr als ein Jahr.")

    # Two calendar years: move the smaller part by 52 weeks, so that every day keeps its weekday.
    in_first = sum(t.year == first.year for t in times)
    year = first.year if in_first * 2 >= len(times) else last.year
    new_year = date(year, 1, 1)
    total, count = np.zeros(STEPS), np.zeros(STEPS)
    for t, v in zip(times, values, strict=True):
        if t.year != year:
            t += timedelta(days=364 if t.year < year else -364)
        day = (t.date() - new_year).days
        if not 0 <= day < 365:
            continue
        i = day * 96 + t.hour * 4 + t.minute // 15
        total[i] += v * factor
        count[i] += 1
    # In the hour repeated in October two values share a slot; their mean keeps the profile, the hour lost in March is filled below.
    year_kwh = np.divide(total, count, out=np.full(STEPS, np.nan), where=count > 0)
    missing = np.flatnonzero(np.isnan(year_kwh))
    if len(missing) > STEPS * 0.05:
        raise _bad("meter_gaps", "In der Datei fehlen mehr als 5 % der Werte.", missing=len(missing))
    for i in missing.tolist():
        same = [year_kwh[(i + k * 672) % STEPS] for k in (-1, 1, -2, 2, -3, 3)]
        good = [x for x in same if not np.isnan(x)]
        year_kwh[i] = good[0] if good else np.nanmean(year_kwh)
    annual = float(year_kwh.sum())
    if annual < 100:
        raise _bad("meter_empty", "Die Datei enthält fast keinen Verbrauch. Stimmt die Einheit?")
    if annual > 2_000_000:
        raise _bad("meter_too_much", "Der Jahresverbrauch liegt über 2 Mio. kWh. Stimmt die Einheit?")
    return Meter(year_kwh, new_year.weekday(), annual, float(year_kwh.max() * 4), first, last, len(missing))


def pack(values: np.ndarray) -> bytes:
    return zlib.compress(values.astype("<f4").tobytes(), 6)


def unpack(data: bytes) -> np.ndarray:
    return np.frombuffer(zlib.decompress(data), "<f4").astype(float)


def example() -> str:
    """A made-up bakery with a shop, for trying the upload."""
    rng = np.random.default_rng(7)
    lines = ["Datum;Zeit;Leistung in kW"]
    t = datetime(2025, 1, 1)
    while t.year == 2025:
        h = t.hour + t.minute / 60
        kw = 3.2 + 0.5 * np.sin(h / 24 * 2 * np.pi)
        if t.weekday() < 6:
            kw += 24 * np.exp(-(((h - 4.5) / 1.9) ** 2)) + (6.5 if 6 <= h < 18 else 0)
        elif 7 <= h < 11:
            kw += 5
        kw *= 1 + 0.05 * rng.standard_normal()
        value = f"{max(kw, 0):.2f}".replace(".", ",")
        lines.append(f"{t:%d.%m.%Y};{t:%H:%M};{value}")
        t += STEP
    return "\r\n".join(lines) + "\r\n"
