"""Full simulation of one design: yield per module, energy flows for several weather years and households, money."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from . import ENGINE_VERSION, loads, pv
from .dispatch import DT, Battery, dispatch
from .finance import FeedIn, FinanceInput, FinanceResult, cash_flow
from .geometry import Building
from .irradiance import STEPS, STEPS_PER_DAY, QuarterYear, Weather, plane_of_array, quarter_year
from .layout import Module, ModuleType, RoofObstacle, orientation
from .shading import Box, ShadeModel, Tree, beam_loss, shade_model

MONTH_DAYS = np.array([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])
MONTH_OF_STEP = np.repeat(np.arange(12), MONTH_DAYS * STEPS_PER_DAY)


@dataclass(frozen=True)
class Demand:
    kind: str  # household | business | meter
    annual_kwh: float = 4000.0
    hours: loads.OpeningHours = field(default_factory=loads.OpeningHours)
    meter: np.ndarray | None = None
    meter_first_weekday: int = 0
    heat_pump: loads.HeatPump | None = None
    car: loads.ElectricCar | None = None


@dataclass(frozen=True)
class Ageing:
    module_per_year: float = 0.005
    battery_after_20_years: float = 0.70


@dataclass(frozen=True)
class Money:
    investment: float
    price_ct_per_kwh: float
    feed_in: FeedIn
    fallback_feed_in: FeedIn  # what remains if the tariff does not (yet) apply
    maintenance_rate: float = 0.015
    price_increase: float = 0.0
    inverter_replacement: float = 0.0


@dataclass(frozen=True)
class Design:
    building: Building
    module_type: ModuleType
    modules: list[Module]
    inverter_kw: float
    roof_obstacles: list[RoofObstacle] = field(default_factory=list)
    trees: list[Tree] = field(default_factory=list)
    boxes: list[Box] = field(default_factory=list)
    neighbour_edges: np.ndarray | None = None

    @property
    def kwp(self) -> float:
        return len(self.modules) * self.module_type.watt_peak / 1000


@dataclass(frozen=True)
class Yield:
    module_kwh: np.ndarray  # AC energy per module, mean over the weather years
    module_unshaded_kwh: np.ndarray
    years: list[int]
    ac_kw: np.ndarray  # (time, years)
    annual_kwh: np.ndarray  # per weather year
    clipped_kwh: float
    shading_loss: float
    quarters: list[QuarterYear]


def compute_yield(design: Design, weather: Weather, losses: pv.Losses | None = None, shade: ShadeModel | None = None) -> Yield:
    losses = losses or pv.Losses()
    t, modules = design.module_type, design.modules
    shade = shade or shade_model(design.building, modules, t, design.roof_obstacles, design.trees, design.boxes, design.neighbour_edges)
    planes: dict[tuple[float, float, bool], list[int]] = {}
    for i, m in enumerate(modules):
        tilt, az = orientation(design.building.face(m.face), m)
        planes.setdefault((round(tilt, 1), round(az, 1), m.tilt > 0.5), []).append(i)
    clear = shade.clear
    inverter = pv.Inverter(design.inverter_kw)
    k_dc = t.watt_peak / 1000 * losses.factor

    quarters: list[QuarterYear] = []
    module_dc, module_free = np.zeros(len(modules)), np.zeros(len(modules))
    ac_years, clipped, ac_sum, dc_sum = [], 0.0, 0.0, 0.0
    lost: np.ndarray | None = None
    for year in weather.years:
        q = quarter_year(weather, year)
        quarters.append(q)
        day = np.flatnonzero(q.sun_zenith < 95)
        if lost is None:
            # The sun takes the same path every year (within 0.2 degrees), so one shading table serves all years.
            lost = np.zeros((len(modules), STEPS), dtype="f4")
            lost[:, day] = beam_loss(shade, q.sun_azimuth[day], 90 - q.sun_zenith[day])
        total = np.zeros(STEPS)
        for (tilt, az, ventilated), idx in planes.items():
            p = plane_of_array(q, tilt, az)
            direct, sky, ground = p.direct[day], p.sky[day], p.ground[day]
            temp, wind = q.temperature[day], q.wind[day]
            free = pv.dc_ratio(direct + sky + ground, temp, wind, ventilated) * k_dc
            free_sum = free.sum()
            for i in idx:
                module_free[i] += free_sum
                if clear[i]:
                    module_dc[i] += free_sum
                    total[day] += free
                else:
                    g = direct * (1 - lost[i, day]) + sky * shade.sky[i] + ground
                    dc = pv.dc_ratio(g, temp, wind, ventilated) * k_dc
                    module_dc[i] += dc.sum()
                    total[day] += dc
        ac, cut = pv.ac_power(total, inverter)
        ac[total <= 0] = 0
        ac_years.append(ac.astype("f4"))
        clipped += cut.sum() * DT
        ac_sum += ac.sum()
        dc_sum += total.sum()
    n = len(weather.years)
    to_ac = (ac_sum / dc_sum if dc_sum else 0.0) * DT / n
    ac_kw = np.column_stack(ac_years) if ac_years else np.zeros((STEPS, 0))
    loss = 1 - module_dc.sum() / module_free.sum() if module_free.sum() else 0.0
    return Yield(
        module_dc * to_ac, module_free * to_ac, weather.years, ac_kw, ac_kw.sum(axis=0) * DT, float(clipped / n), float(loss), quarters
    )


@dataclass(frozen=True)
class Simulation:
    kwp: float
    result: dict[str, object]
    yields: Yield
    finance: FinanceResult
    finance_fallback: FinanceResult


def simulate(
    design: Design,
    weather: Weather,
    demand: Demand,
    battery: Battery | None,
    export_limit_share: float | None,
    money: Money,
    ageing: Ageing | None = None,
    losses: pv.Losses | None = None,
) -> Simulation:
    """Run the design through every weather year and, for homes, every measured household profile."""
    ageing = ageing or Ageing()
    y = compute_yield(design, weather, losses)
    clocks = [loads.local_clock(q.times, q.year) for q in y.quarters]
    names = loads.household_names() if demand.kind == "household" else ["one"]
    base, extra_hp, solar, year_of = [], [], [], []
    for k, clock in enumerate(clocks):
        for name in names:
            if demand.kind == "household":
                b = loads.household(name, demand.annual_kwh, clock)
            elif demand.kind == "business":
                b = loads.business(demand.annual_kwh, demand.hours, clock)
            else:
                assert demand.meter is not None
                b = loads.metered(demand.meter, demand.meter_first_weekday, clock)
            hp = loads.heat_pump(demand.heat_pump, y.quarters[k].temperature, clock) if demand.heat_pump else np.zeros(STEPS)
            base.append(b)
            extra_hp.append(hp)
            solar.append(y.ac_kw[:, k])
            year_of.append(k)
    load = np.column_stack(base) + np.column_stack(extra_hp)
    pv_kw = np.column_stack(solar).astype("f8")
    n = load.shape[1]
    # Second half of the scenarios: the same system after 20 years of ageing.
    old = 1 - ageing.module_per_year * 19
    pv_all = np.concatenate([pv_kw, pv_kw * old], axis=1)
    load_all = np.concatenate([load, load], axis=1)
    car = np.zeros_like(load_all)
    if demand.car:
        per = len(names)
        for k, clock in enumerate(clocks):
            cols = [c for c in range(2 * n) if (c % n) // per == k]
            car[:, cols] = loads.car_charging(demand.car, pv_all[:, cols] - load_all[:, cols], clock)
        load_all = load_all + car
    cap = battery.capacity_kwh if battery else 0.0
    capacity = np.concatenate([np.full(n, cap), np.full(n, cap * ageing.battery_after_20_years)])
    limit = design.kwp * export_limit_share if export_limit_share is not None else np.inf
    flows = dispatch(pv_all, load_all, capacity, battery, limit)
    a = flows.annual()
    self_used = a["load"] - a["grid_import"]

    new, aged = slice(0, n), slice(n, 2 * n)

    def money_for(own: tuple[float, float], out: tuple[float, float], feed: FeedIn) -> FinanceResult:
        return cash_flow(
            FinanceInput(
                money.investment, money.price_ct_per_kwh, feed, money.maintenance_rate, money.price_increase, money.inverter_replacement
            ),
            own,
            out,
        )

    own = (float(self_used[new].mean()), float(self_used[aged].mean()))
    out = (float(a["grid_export"][new].mean()), float(a["grid_export"][aged].mean()))
    finance = money_for(own, out, money.feed_in)
    fallback = money_for(own, out, money.fallback_feed_in)
    per_case = [
        money_for(
            (float(self_used[i]), float(self_used[n + i])), (float(a["grid_export"][i]), float(a["grid_export"][n + i])), money.feed_in
        )
        for i in range(n)
    ]

    def spread(x: np.ndarray) -> dict[str, float]:
        return {"mean": float(x[new].mean()), "low": float(x[new].min()), "high": float(x[new].max())}

    pv_a, load_a = a["pv"], a["load"]
    share_self = self_used / np.maximum(pv_a, 1e-9)
    autarky = self_used / np.maximum(load_a, 1e-9)
    first = [r.rows[0].savings + r.rows[0].feed_in for r in per_case]
    paybacks = [r.payback_years for r in per_case]
    known = [p for p in paybacks if p is not None]

    def monthly(x: np.ndarray) -> list[float]:
        return [float(v) for v in np.bincount(MONTH_OF_STEP, x[:, new].mean(axis=1), 12) * DT]

    def typical_day(months: tuple[int, ...]) -> dict[str, list[float]]:
        """Mean power for every quarter-hour of the local clock. The steps themselves are UTC, so summer is two hours ahead of them."""
        sel = np.isin(MONTH_OF_STEP, months)
        quarter = np.concatenate([clock.quarter[sel] for clock in clocks])
        count = np.bincount(quarter, minlength=STEPS_PER_DAY)
        shape = {}
        for name, x in (
            ("pv", flows.pv),
            ("load", flows.load),
            ("charge", flows.charge),
            ("discharge", flows.discharge),
            ("import", flows.grid_import),
            ("export", flows.grid_export),
        ):
            # Scenarios are ordered by weather year, then household.
            by_year = x[sel][:, new].reshape(len(x[sel]), len(clocks), len(names)).mean(axis=2)
            shape[name] = [round(float(v), 3) for v in np.bincount(quarter, by_year.T.ravel(), STEPS_PER_DAY) / count]
        return shape

    result: dict[str, object] = {
        "engine_version": ENGINE_VERSION,
        "kwp": round(design.kwp, 3),
        "module_count": len(design.modules),
        "weather_years": y.years,
        "scenarios": n,
        "pv_kwh": spread(pv_a),
        "specific_yield": float(pv_a[new].mean() / design.kwp) if design.kwp else 0.0,
        "shading_loss": y.shading_loss,
        "clipped_kwh": float(y.clipped_kwh),
        "load_kwh": spread(load_a),
        "heat_pump_kwh": float(np.column_stack(extra_hp).sum(axis=0).mean() * DT),
        "car_kwh": float(car[:, new].sum(axis=0).mean() * DT),
        "self_used_kwh": spread(self_used),
        "self_consumption": spread(share_self),
        "autarky": spread(autarky),
        "import_kwh": spread(a["grid_import"]),
        "export_kwh": spread(a["grid_export"]),
        "curtailed_kwh": spread(a["curtailed"]),
        "battery": {
            "charged_kwh": float(a["charge"][new].mean()),
            "discharged_kwh": float(a["discharge"][new].mean()),
            "loss_kwh": float(a["battery_loss"][new].mean()),
            "cycles": float(a["discharge"][new].mean() / cap) if cap else 0.0,
        },
        "balance_error": flows.balance_error(),
        "monthly": {"pv": monthly(flows.pv), "load": monthly(flows.load), "import": monthly(flows.grid_import), "export": monthly(flows.grid_export), "self_used": monthly(flows.load - flows.grid_import)},
        "typical_days": {"summer": typical_day((5, 6, 7)), "transition": typical_day((2, 3, 8, 9)), "winter": typical_day((11, 0, 1))},
        "first_year_benefit": {"mean": finance.rows[0].savings + finance.rows[0].feed_in, "low": min(first), "high": max(first)},
        "payback_years": {"mean": finance.payback_years, "low": min(known, default=None), "high": max(known) if len(known) == len(paybacks) else None},
        "modules": {m.id: round(float(v), 1) for m, v in zip(design.modules, y.module_kwh, strict=True)},
        "module_shading": {m.id: round(float(1 - v / f), 4) if f else 0.0 for m, v, f in zip(design.modules, y.module_kwh, y.module_unshaded_kwh, strict=True)},
    }  # fmt: skip
    return Simulation(design.kwp, result, y, finance, fallback)
