"""Accuracy gates 4 and 5: energy balance below 0.1 % and money within 1 EUR per year of an independent calculation."""

import numpy as np
import pytest

from solarengine import loads
from solarengine.dispatch import Battery, dispatch
from solarengine.finance import FeedIn, FinanceInput, cash_flow
from solarengine.geometry import box_corners, build_manual
from solarengine.irradiance import quarter_year
from solarengine.layout import FillRequest, ModuleType, Rules, fill, validate
from solarengine.shading import Box, Tree
from solarengine.simulate import Demand, Design, Money, simulate

MOD = ModuleType(1.134, 1.762, 450)
MONEY = Money(19_850, 33.0, FeedIn(7.0), FeedIn(0.0))


def house(limit: int = 22) -> Design:
    b = build_manual([tuple(p) for p in box_corners(0, 0, 11, 9, 0)], "gable", 5.5, 38, 180)
    south = next(f for f in b.faces if abs(f.azimuth - 180) < 1)
    mods = fill(b, south, None, [], MOD, Rules(), FillRequest(max_modules=limit))
    assert mods and not validate(b, [], mods, MOD, Rules())
    return Design(b, MOD, mods, 8.0, trees=[Tree(8, -9, 9, 2.5)], boxes=[Box(-6, -16, 10, 8, 9)])


CASES = {
    "plain": Demand("household", 4500),
    "heat_pump_and_car": Demand(
        "household", 4500, heat_pump=loads.HeatPump(14_000), car=loads.ElectricCar(12_000, solar_led=True, home_by_day=True)
    ),
    "business": Demand("business", 60_000),
}


@pytest.mark.parametrize("case", CASES)
@pytest.mark.parametrize("cap", [None, 0.5])
@pytest.mark.parametrize("battery", [None, Battery(10, 5)])
def test_energy_balance(bonn, case, cap, battery) -> None:
    r = simulate(house(), bonn, CASES[case], battery, cap, MONEY).result
    print(f"GATE balance {case} cap={cap} battery={battery is not None}: {r['balance_error']:.2e}")
    assert r["balance_error"] < 0.001


def test_battery_limits_and_separate_books() -> None:
    rng = np.random.default_rng(1)
    solar, demand = rng.uniform(0, 8, (5000, 3)), rng.uniform(0, 4, (5000, 3))
    cap = np.array([6.0, 6.0, 4.0])
    f = dispatch(solar, demand, cap, Battery(6, 3, standby_w=0), 4.0)
    soc = 0.2 * cap + np.cumsum(f.charge * 0.25 * 0.95 - f.discharge * 0.25 / 0.95, axis=0)
    assert f.charge.max() <= 3 + 1e-9 and f.discharge.max() <= 3 + 1e-9
    assert (soc >= -1e-9).all() and (soc <= cap + 1e-9).all()
    assert f.grid_export.max() <= 4.0
    assert (f.grid_import >= -1e-12).all() and (f.curtailed >= -1e-12).all()
    e = f.annual()
    used = e["load"] + e["grid_export"] + e["curtailed"] + e["battery_loss"] + e["soc_change"]
    assert e["pv"] + e["grid_import"] == pytest.approx(used)


def test_published_example() -> None:
    """The worked example of the plan: 1,039.50 + 472.50 - 297.75 = 1,214.25 EUR and 16.3 years."""
    r = cash_flow(FinanceInput(19_850, 33, FeedIn(7.0)), (3150, 3150), (6750, 6750))
    assert r.rows[0].savings == pytest.approx(1039.50)
    assert r.rows[0].feed_in == pytest.approx(472.50)
    assert r.rows[0].costs == pytest.approx(297.75)
    assert r.rows[0].net == pytest.approx(1214.25)
    assert r.payback_years == pytest.approx(19_850 / 1214.25, abs=0.01)


def independent_sheet(invest, price, growth, feed, upkeep, repl, own, out, years=20):
    """A second calculation in the style of a spreadsheet: whole columns, no shared code."""
    n = np.arange(years)
    own_col = np.linspace(own[0], own[1], years)
    out_col = np.linspace(out[0], out[1], years)
    net = own_col * price * np.power(1 + growth, n) + out_col * feed - invest * upkeep
    net[12] -= repl
    return net


@pytest.mark.parametrize(
    ("invest", "price", "growth", "feed", "repl", "own", "out"),
    [
        (19_850, 0.33, 0.0, 0.07, 0, (3150, 2900), (6750, 6200)),
        (14_200, 0.29, 0.02, 0.065, 1500, (2100, 2000), (4100, 3700)),
        (88_000, 0.215, 0.01, 0.0, 9000, (52_000, 47_500), (31_000, 28_000)),
    ],
)
def test_money_matches_independent_sheet(invest, price, growth, feed, repl, own, out) -> None:
    r = cash_flow(FinanceInput(invest, price * 100, FeedIn(feed * 100), 0.015, growth, repl), own, out)
    sheet = independent_sheet(invest, price, growth, feed, 0.015, repl, own, out)
    diff = np.abs(np.array([x.net for x in r.rows]) - sheet)
    print(f"GATE finance largest yearly difference {diff.max():.6f} EUR")
    assert diff.max() < 1.0
    if r.irr is not None:
        assert -invest + (sheet / (1 + r.irr) ** np.arange(1, 21)).sum() == pytest.approx(0, abs=0.5)


def test_no_payback_and_no_gain_when_it_never_pays() -> None:
    r = cash_flow(FinanceInput(50_000, 10, FeedIn(0)), (100, 100), (0, 0))
    assert r.payback_years is None and r.total_gain < 0


def test_loads_sum_to_the_requested_energy(bonn) -> None:
    q = quarter_year(bonn, 2022)
    c = loads.local_clock(q.times, 2022)
    for name in loads.household_names():
        assert loads.household(name, 4000, c).sum() / 4 == pytest.approx(4000)
    b = loads.business(80_000, loads.OpeningHours(), c)
    assert b.sum() / 4 == pytest.approx(80_000)
    assert b[(c.weekday == 2) & (c.quarter == 40)].mean() > 3 * b[(c.weekday == 6) & (c.quarter == 40)].mean()
    hp = loads.heat_pump(loads.HeatPump(12_000, 3.0), q.temperature, c)
    assert hp.sum() / 4 == pytest.approx(4000)
    assert hp[c.day < 31].sum() > 4 * hp[(c.day > 181) & (c.day < 212)].sum()


def test_car_gets_its_energy_and_follows_the_sun(bonn) -> None:
    q = quarter_year(bonn, 2022)
    c = loads.local_clock(q.times, 2022)
    sun = np.maximum(0, 6 * np.sin((c.quarter - 24) / 48 * np.pi))[:, None]
    need = 15_000 / 100 * 19 * 0.85
    led = loads.car_charging(loads.ElectricCar(15_000, solar_led=True, home_by_day=True), sun, c)
    evening = loads.car_charging(loads.ElectricCar(15_000), sun, c)
    assert led.sum() / 4 == pytest.approx(need, rel=0.005)
    assert evening.sum() / 4 == pytest.approx(need, rel=0.005)
    assert led.max() <= 11 + 1e-9
    assert (led * (sun > 1)).sum() > 3 * (evening * (sun > 1)).sum()


def test_shading_and_export_cap_only_cost_energy(bonn) -> None:
    free = simulate(house(), bonn, CASES["plain"], None, None, MONEY).result
    capped = simulate(house(), bonn, CASES["plain"], None, 0.5, MONEY).result
    assert 0 < free["shading_loss"] < 0.5
    assert capped["curtailed_kwh"]["mean"] > 0
    assert capped["export_kwh"]["mean"] < free["export_kwh"]["mean"]
    assert sum(free["modules"].values()) == pytest.approx(free["pv_kwh"]["mean"], rel=0.001)


def test_typical_days_run_on_the_local_clock(bonn) -> None:
    r = simulate(house(), bonn, CASES["plain"], None, None, MONEY).result
    t = np.arange(96) / 4 + 0.125
    centre = {k: float(np.average(t, weights=d["pv"])) for k, d in r["typical_days"].items()}
    # The sun stands highest over Bonn at about 13:35 in summer time and at 12:30 to 12:45 in winter.
    assert centre["summer"] == pytest.approx(13.6, abs=0.35)
    assert centre["winter"] == pytest.approx(12.6, abs=0.35)
    for d in r["typical_days"].values():
        assert np.subtract(d["load"], d["import"]) == pytest.approx(np.subtract(d["pv"], d["export"]), abs=0.003)
