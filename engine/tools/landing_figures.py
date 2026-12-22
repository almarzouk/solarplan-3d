"""Writes frontend/src/lib/measured.json: real figures for two pictures on the landing page.

1. The output of the example house for every quarter-hour of 14 May 2022, a clear day in the recorded Bonn weather.
2. The deviation of the engine from PVGIS at the ten reference sites, the same comparison as accuracy gate 1.

Run it again after a change to the engine: uv run --with pytest python tools/landing_figures.py
"""

import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).parents[2]
sys.path.insert(0, str(ROOT / "engine" / "tests"))

from conftest import SITES, load_weather  # noqa: E402

from solarengine import loads, pv  # noqa: E402
from solarengine.geometry import build_manual  # noqa: E402
from solarengine.irradiance import plane_of_array, quarter_year  # noqa: E402
from solarengine.layout import Module, ModuleType, RoofObstacle  # noqa: E402
from solarengine.shading import Tree  # noqa: E402
from solarengine.simulate import Design, compute_yield  # noqa: E402

LIB = ROOT / "frontend" / "src" / "lib"
YEAR, DAY = 2022, 134  # 14 May
INVERTER_KW = 10.0  # what the price list picks for this system
NAMES = {
    "hamburg": "Hamburg", "rostock": "Rostock", "berlin": "Berlin", "muenster": "Münster", "bonn": "Bonn", "leipzig": "Leipzig",
    "frankfurt": "Frankfurt", "heidelberg": "Heidelberg", "muenchen": "München", "freiburg": "Freiburg",
}  # fmt: skip


def example_day() -> list[float]:
    d = json.loads((LIB / "example.json").read_text())["design"]
    b = d["building"]
    building = build_manual([tuple(p) for p in b["footprint"]], b["roof"], b["eave_height"], b["pitch"], b["azimuth"])
    modules = [Module(m["id"], m["face"], m["x"], m["y"], m["rot"], m["portrait"], m["tilt"]) for m in d["modules"]]
    obstacles = [RoofObstacle(o["id"], o["face"], o["kind"], o["x"], o["y"], o["w"], o["h"], o["height"]) for o in d["roof_obstacles"]]
    trees = [Tree(t["x"], t["y"], t["height"], t["radius"]) for t in d["trees"]]
    y = compute_yield(Design(building, ModuleType(1.134, 1.722, 440), modules, INVERTER_KW, obstacles, trees), load_weather("bonn"))
    k = y.years.index(YEAR)
    clock = loads.local_clock(y.quarters[k].times, YEAR)
    today = clock.day == DAY - 1
    kw = np.zeros(96)
    kw[clock.quarter[today]] = y.ac_kw[today, k]
    return [round(float(v), 2) for v in kw]


def deviation(site: str) -> dict[str, object]:
    m, w = SITES[site], load_weather(site)
    out = []
    for year in w.years:
        q = quarter_year(w, year)
        p = plane_of_array(q, m["tilt"], m["azimuth"])
        dc = pv.dc_ratio(p.direct + p.sky + p.ground, q.temperature, q.wind, ventilated=False)
        ac, _ = pv.ac_power(dc * 10 * pv.Losses().factor, pv.Inverter(9.0))
        out.append(round(float(ac.sum() / 4 / 10 / m["pvgis_kwh_per_kwp"][str(year)] - 1) * 100, 2))
    return {"name": NAMES[site], "lat": m["lat"], "tilt": m["tilt"], "azimuth": m["azimuth"], "percent": out}


if __name__ == "__main__":
    sites = sorted((deviation(s) for s in SITES), key=lambda s: -float(str(s["lat"])))
    data = {"day": {"date": "2022-05-14", "day_of_year": DAY, "kw": example_day()}, "pvgis": {"years": [2021, 2022, 2023], "sites": sites}}
    (LIB / "measured.json").write_text(json.dumps(data, ensure_ascii=False) + "\n")
    print("kWh", sum(data["day"]["kw"]) / 4, "largest deviation", max(abs(v) for s in sites for v in s["percent"]))
