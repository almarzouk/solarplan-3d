"""Accuracy gate 1: unshaded annual yield within 3 % of PVGIS 5.3 at ten German sites, year by year.

The hourly PV output of PVGIS itself (mountingplace=building, loss=14) for the same years was recorded with
the weather series. The gate runs twice: with the PVGIS loss figure and with our itemised default losses.
"""

import numpy as np
import pytest
from conftest import SITES, load_weather

from solarengine import pv
from solarengine.irradiance import plane_of_array, quarter_year

LIMIT = 0.03


@pytest.mark.parametrize("site", SITES)
def test_yield_within_three_percent(site: str) -> None:
    m = SITES[site]
    w = load_weather(site)
    same, ours = [], []
    for year in w.years:
        q = quarter_year(w, year)
        p = plane_of_array(q, m["tilt"], m["azimuth"])
        dc = pv.dc_ratio(p.direct + p.sky + p.ground, q.temperature, q.wind, ventilated=False)
        ref = m["pvgis_kwh_per_kwp"][str(year)]
        same.append(dc.sum() / 4 * 0.86 / ref - 1)
        ac, _ = pv.ac_power(dc * 10 * pv.Losses().factor, pv.Inverter(9.0))
        ours.append(ac.sum() / 4 / 10 / ref - 1)
    print(f"GATE pvgis {site:11s} same-loss {np.round(np.array(same) * 100, 2)} own-loss {np.round(np.array(ours) * 100, 2)} %")
    assert max(map(abs, same)) <= LIMIT
    assert max(map(abs, ours)) <= LIMIT


def test_ten_sites_are_covered() -> None:
    assert len(SITES) == 10


def test_quarter_hours_keep_the_hourly_energy(bonn) -> None:
    for year in bonn.years:
        q = quarter_year(bonn, year)
        hourly = (bonn.beam + bonn.diffuse)[bonn.times.year == year].sum()
        assert len(q.times) == 35_040
        assert q.ghi.sum() / 4 == pytest.approx(hourly, rel=0.005)
