"""Queue, run and cache simulations. Only the worker imports the numerical part of the engine."""

from __future__ import annotations

import hashlib
import json
import logging
import uuid
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING, Any

from solarengine import ENGINE_VERSION
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.deps import may_see
from app.core.errors import AppError
from app.models import CatalogItem, Design, DesignVersion, MeterUpload, PriceList, Simulation, SimulationCache, TariffVersion, User
from app.schemas import DesignPayload

from . import layouts, lod2, meters, pricing, tariffs

if TYPE_CHECKING:
    from solarengine.finance import FinanceResult

log = logging.getLogger("simulations")
MAX_ATTEMPTS = 2
STALE = timedelta(minutes=10)
MAINTENANCE_RATE = 0.015
INVERTER_YEAR = 13


class MeterGone(Exception):
    """The uploaded load profile was deleted before the calculation ran."""


def relevant(p: DesignPayload) -> dict[str, Any]:
    """The part of a design that changes the result; labels and the drawn areas do not."""
    d = p.model_dump(mode="json", exclude={"areas"})
    d["location"] = {"lat": p.location.lat, "lon": p.location.lon, "state": p.location.state}
    return d


def content_hash(value: Any) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def cache_key(input_hash: str, tariff: TariffVersion, prices: PriceList, module: CatalogItem, site: str = "") -> str:
    s = get_settings()
    versions = [
        ENGINE_VERSION,
        tariff.code,
        tariff.status,
        content_hash(tariff.rules),
        prices.code,
        content_hash(prices.data),
        content_hash(module.data),
        *([site] if site else []),
    ]
    return content_hash([input_hash, *versions, s.weather_source, s.weather_first_year, s.weather_last_year])


def _may_see(db: Session, user: User, owner_id: uuid.UUID) -> bool:
    owner = db.get(User, owner_id)
    return owner is not None and may_see(user, owner)


def readable_meter(db: Session, meter_id: uuid.UUID, user: User | None) -> MeterUpload:
    """An upload without an account is found by its random id; one of an account only by its owner and staff."""
    m = db.get(MeterUpload, meter_id)
    allowed = m is not None and m.expires_at > datetime.now(UTC)
    if m is not None and m.owner_id is not None:
        allowed = allowed and user is not None and _may_see(db, user, m.owner_id)
    if m is None or not allowed:
        raise AppError(422, "meter_gone", "Der Lastgang ist nicht mehr gespeichert. Bitte laden Sie ihn noch einmal hoch.")
    return m


def enqueue(db: Session, p: DesignPayload, user: User | None) -> Simulation:
    """Validate the layout, answer from the cache if possible, otherwise put the job in the queue."""
    c = layouts.context(db, p)
    layouts.ensure_on_sale(c)
    kwp = layouts.ensure_valid(c)
    tariff = tariffs.find(db, p.commissioning)
    tariffs.apply(tariff, kwp, p.controllable)
    if p.demand.meter_id is not None:
        meter = readable_meter(db, p.demand.meter_id, user)
        p = p.model_copy(update={"demand": p.demand.model_copy(update={"annual_kwh": max(500.0, round(meter.annual_kwh, 1))})})
    prices = pricing.active_price_list(db)
    sim = Simulation(
        id=uuid.uuid4(), status="queued", input=p.model_dump(mode="json"), input_hash=content_hash(relevant(p)), result=None,
        tariff_id=tariff.id, price_list_id=prices.id, owner_id=user.id if user and not user.is_demo else None,
        expires_at=datetime.now(UTC) + timedelta(hours=get_settings().anonymous_ttl_hours),
    )  # fmt: skip
    hit = db.get(SimulationCache, cache_key(sim.input_hash, tariff, prices, c.item, c.site))
    if hit is not None and p.demand.kind != "meter":
        hit.used_at = datetime.now(UTC)
        sim.status, sim.result, sim.engine_version, sim.finished_at = "done", hit.result, ENGINE_VERSION, datetime.now(UTC)
    db.add(sim)
    db.commit()
    if get_settings().jobs_inline and sim.status == "queued":
        execute(db, sim.id)
        db.refresh(sim)
    return sim


def claim(db: Session) -> uuid.UUID | None:
    """Take the oldest waiting job. A job whose worker died is picked up again after ten minutes."""
    row = db.execute(
        text(
            """
            UPDATE simulations SET status = 'running', started_at = now(), attempts = attempts + 1
            WHERE id = (
                SELECT id FROM simulations
                WHERE status = 'queued' OR (status = 'running' AND started_at < now() - make_interval(mins => :stale) AND attempts < :tries)
                ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED
            ) RETURNING id
            """
        ),
        {"stale": STALE.seconds // 60, "tries": MAX_ATTEMPTS},
    ).scalar()
    db.commit()
    return row


def execute(db: Session, sim_id: uuid.UUID) -> None:
    from .weather import WeatherUnavailable

    sim = db.get(Simulation, sim_id)
    if sim is None:
        return
    try:
        result, key = run(db, sim)
        if DesignPayload.model_validate(sim.input).demand.kind != "meter":
            db.merge(SimulationCache(key=key, result=result, used_at=datetime.now(UTC)))
        sim.status, sim.result, sim.engine_version, sim.error = "done", result, ENGINE_VERSION, None
    except WeatherUnavailable:
        db.rollback()
        sim.status, sim.error = "failed", "weather_unavailable"
    except MeterGone:
        db.rollback()
        sim.status, sim.error = "failed", "meter_gone"
    except Exception:
        log.exception("simulation %s failed", sim_id)
        db.rollback()
        sim.status, sim.error = "failed", "internal"
    sim.finished_at = datetime.now(UTC)
    db.commit()


def run(db: Session, sim: Simulation) -> tuple[dict[str, Any], str]:
    from solarengine import loads, pv
    from solarengine.dispatch import Battery
    from solarengine.shading import Box, Tree
    from solarengine.simulate import Demand, Money, simulate
    from solarengine.simulate import Design as EngineDesign

    from .weather import get_weather

    p = DesignPayload.model_validate(sim.input)
    c = layouts.context(db, p)
    kwp = layouts.ensure_valid(c)
    tariff, prices = db.get(TariffVersion, sim.tariff_id), db.get(PriceList, sim.price_list_id)
    assert tariff is not None and prices is not None
    applied = tariffs.apply(tariff, kwp, p.controllable)
    inverter = pricing.pick_inverter(db, kwp)
    flat = any(m.tilt > 0.5 for m in c.modules)
    cost = pricing.quote_lines(prices, p.segment, kwp, flat, p.battery_kwh)
    ac_kw = float(inverter.data["ac_kw"])
    replacement = round(ac_kw * prices.data["inverter_replacement_per_kw"] + prices.data["inverter_replacement_base"], 2)

    d = p.demand
    hours = loads.OpeningHours(tuple(d.hours.weekdays), d.hours.start, d.hours.end, d.hours.base_share)
    upload = db.get(MeterUpload, d.meter_id) if d.meter_id else None
    if d.kind == "meter" and upload is None:
        raise MeterGone
    demand = Demand(
        d.kind, d.annual_kwh, hours,
        meter=meters.unpack(upload.data) if upload else None, meter_first_weekday=upload.first_weekday if upload else 0,
        heat_pump=loads.HeatPump(d.heat_pump.heat_kwh, d.heat_pump.seasonal_cop) if d.heat_pump else None,
        car=loads.ElectricCar(d.car.km_per_year, d.car.kwh_per_100km, solar_led=d.car.solar_led, home_by_day=d.car.home_by_day) if d.car else None,
    )  # fmt: skip
    battery = Battery(p.battery_kwh, max(2.5, min(p.battery_kwh * 0.5, 100.0))) if p.battery_kwh > 0 else None
    engine_design = EngineDesign(
        c.building, c.module_type, c.modules, ac_kw, c.obstacles,
        [Tree(t.x, t.y, t.height, t.radius) for t in p.trees],
        [Box(b.x, b.y, b.w, b.d, b.height, b.rot) for b in p.boxes],
        c.neighbour_edges,
    )  # fmt: skip
    weather = get_weather(db, p.location.lat, p.location.lon)
    money = Money(cost["total"], p.price_ct, applied.feed_in, applied.fallback, MAINTENANCE_RATE, p.price_increase, replacement)
    s = simulate(engine_design, weather, demand, battery, applied.export_cap, money)
    losses = pv.Losses()
    result = s.result | {
        "inverter": {"code": inverter.code, "name": inverter.name, "ac_kw": ac_kw},
        "tariff": applied.info,
        "cost": cost,
        "finance": finance_out(s.finance),
        "finance_without_tariff": finance_out(s.finance_fallback) if applied.version.status == "pending_approval" else None,
        "assumptions": {
            "engine_version": ENGINE_VERSION,
            "weather": {"source": "PVGIS 5.3, SARAH3 / ERA5", "years": [weather.years[0], weather.years[-1]], "lat": weather.latitude, "lon": weather.longitude, "elevation": weather.elevation},
            "load_profiles": {"household": "opsd", "business": "opening_hours", "meter": "upload"}[d.kind],
            "losses": {k: getattr(losses, k) for k in ("soiling", "mismatch", "wiring", "light_induced", "snow", "availability")},
            "inverter_efficiency": 0.96,
            "module_degradation": 0.005,
            "battery": {"round_trip": 0.9025, "power_kw": battery.power_kw, "capacity_after_20_years": 0.7} if battery else None,
            "building": {"source": p.building.source, "neighbours": len(c.neighbours)} | (
                {"attribution": lod2.REGIONS[lod2.get(db, p.building.id).region].attribution} if p.building.source == "official" else {}
            ),
            "partial_shading": "double_share",
            "maintenance_rate": MAINTENANCE_RATE,
            "inverter_replacement": {"year": INVERTER_YEAR, "eur": replacement},
            "price_ct": p.price_ct,
            "price_increase": p.price_increase,
            "commissioning": p.commissioning.isoformat(),
            "setback": {"state": c.setback.state, "edge_m": c.rules.edge, "obstacle_m": c.rules.obstacle, "party_wall_m": c.rules.party_wall, "confirmed": c.setback.confirmed},
            "price_list": prices.code,
            "tariff": tariff.code,
        },
    }  # fmt: skip
    return result, cache_key(sim.input_hash, tariff, prices, c.item, c.site)


def finance_out(f: FinanceResult) -> dict[str, Any]:
    return {
        "payback_years": f.payback_years,
        "irr": f.irr,
        "total_gain": round(f.total_gain, 2),
        "cost_per_kwh_ct": f.cost_per_kwh,
        "rows": [
            {"year": r.year, "self_used_kwh": round(r.self_used_kwh), "exported_kwh": round(r.exported_kwh), "savings": round(r.savings, 2),
             "feed_in": round(r.feed_in, 2), "costs": round(r.costs, 2), "net": round(r.net, 2), "cumulative": round(r.cumulative, 2)}
            for r in f.rows
        ],
    }  # fmt: skip


def save_version(db: Session, design: Design, p: DesignPayload, sim: Simulation, author: User, note: str = "") -> DesignVersion:
    """Attach a finished calculation to a design as a new, unchangeable version."""
    number = (max((v.number for v in design.versions), default=0)) + 1
    sim.expires_at = None
    sim.owner_id = design.owner_id
    version = DesignVersion(number=number, payload=p.model_dump(mode="json"), simulation=sim, author_id=author.id, note=note)
    design.versions.append(version)
    design.current_version = number
    design.segment = p.segment
    design.address = p.location.label
    design.updated_at = datetime.now(UTC)
    return version


def cleanup(db: Session) -> int:
    """Delete calculations nobody saved, and cache entries unused for 90 days."""
    n = db.execute(
        text(
            "DELETE FROM simulations WHERE expires_at < now() AND NOT EXISTS (SELECT 1 FROM design_versions v WHERE v.simulation_id = simulations.id)"
        )
    )
    # Requests that never became a contract go half a year after they were closed.
    db.execute(
        text(
            "DELETE FROM projects p WHERE closed_at < now() - interval '180 days' AND NOT EXISTS "
            "(SELECT 1 FROM quotes q WHERE q.project_id = p.id AND q.status IN ('accepted', 'replaced') AND q.decided_at IS NOT NULL)"
        )
    )
    db.execute(text("DELETE FROM simulation_cache WHERE used_at < now() - interval '90 days'"))
    db.execute(text("DELETE FROM meter_uploads WHERE expires_at < now()"))
    db.execute(text("DELETE FROM geocode_cache WHERE fetched_at < now() - interval '30 days'"))
    db.execute(text("DELETE FROM user_sessions WHERE expires_at < now()"))
    db.commit()
    return n.rowcount  # type: ignore[attr-defined, no-any-return]


def for_reader(db: Session, sim_id: uuid.UUID, user: User | None) -> Simulation | None:
    """Unsaved results are found by their random id; results of an account only by its owner and staff."""
    sim = db.scalar(select(Simulation).where(Simulation.id == sim_id))
    if sim is None or sim.owner_id is None:
        return sim
    allowed = user is not None and _may_see(db, user, sim.owner_id)
    return sim if allowed else None
