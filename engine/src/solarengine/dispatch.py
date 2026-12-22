"""Energy flows between PV, demand, battery and grid for many scenarios at once."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

DT = 0.25


@dataclass(frozen=True)
class Battery:
    capacity_kwh: float  # usable
    power_kw: float
    charge_efficiency: float = 0.95
    discharge_efficiency: float = 0.95
    standby_w: float = 8.0


@dataclass(frozen=True)
class Flows:
    """Average power in kW per step and scenario, all on the AC side."""

    pv: np.ndarray
    load: np.ndarray
    charge: np.ndarray
    discharge: np.ndarray
    grid_import: np.ndarray
    grid_export: np.ndarray
    curtailed: np.ndarray
    battery_loss: np.ndarray  # kWh per scenario
    soc_change: np.ndarray  # kWh per scenario

    def annual(self) -> dict[str, np.ndarray]:
        e = {k: getattr(self, k).sum(axis=0) * DT for k in ("pv", "load", "charge", "discharge", "grid_import", "grid_export", "curtailed")}
        return e | {"battery_loss": self.battery_loss, "soc_change": self.soc_change}

    def balance_error(self) -> float:
        """Largest relative gap between energy in and energy out over all scenarios."""
        e = self.annual()
        got = e["pv"] + e["grid_import"]
        used = e["load"] + e["grid_export"] + e["curtailed"] + e["battery_loss"] + e["soc_change"]
        return float(np.max(np.abs(got - used) / np.maximum(got, 1e-9)))


def dispatch(pv: np.ndarray, load: np.ndarray, capacity: np.ndarray, battery: Battery | None, export_limit_kw: float) -> Flows:
    """Demand first, then battery, then grid. `capacity` is the usable battery capacity per scenario (kWh).

    Losses are counted where they happen, so `balance_error` is a real check and not zero by construction.
    """
    pv, load = np.asarray(pv, "f8"), np.asarray(load, "f8")
    surplus = np.maximum(pv - load, 0)
    deficit = np.maximum(load - pv, 0)
    n = pv.shape[1]
    charge, discharge = np.zeros_like(pv), np.zeros_like(pv)
    loss = np.zeros(n)
    soc_change = np.zeros(n)
    if battery is not None and battery.capacity_kwh > 0:
        soc = start = capacity * 0.2
        ce, de, pmax = battery.charge_efficiency, battery.discharge_efficiency, battery.power_kw
        standby = battery.standby_w / 1000 * DT
        for i in range(len(pv)):
            c = np.minimum(np.minimum(surplus[i], pmax), (capacity - soc) / (ce * DT))
            d = np.minimum(np.minimum(deficit[i], pmax), soc * de / DT)
            idle = np.minimum(standby, soc - d * DT / de)
            soc = soc + c * DT * ce - d * DT / de - idle
            loss += c * DT * (1 - ce) + d * DT * (1 / de - 1) + idle
            charge[i], discharge[i] = c, d
        soc_change = soc - start
    left = surplus - charge
    export = np.minimum(left, export_limit_kw)
    return Flows(pv, load, charge, discharge, deficit - discharge, export, left - export, loss, soc_change)
