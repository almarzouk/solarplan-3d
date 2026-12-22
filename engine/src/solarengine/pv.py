"""Module and inverter model."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pvlib

# Faiman heat-loss coefficients used by PVGIS: roof-parallel (little rear ventilation) and free-standing.
FLUSH = (20.0, 0.0)
VENTILATED = (26.9, 6.2)
# Crystalline silicon gains slightly from the German light spectrum. PVGIS 5.3 reports +1.40 to +1.80 %
# for the ten reference sites (field l_spec); this is their mean.
SPECTRAL_GAIN = 1.0167


@dataclass(frozen=True)
class Losses:
    """Shares lost between module and grid connection, inverter excluded."""

    soiling: float = 0.02
    mismatch: float = 0.02
    wiring: float = 0.02
    light_induced: float = 0.015
    snow: float = 0.01
    availability: float = 0.01

    @property
    def factor(self) -> float:
        f = 1.0
        for v in (self.soiling, self.mismatch, self.wiring, self.light_induced, self.snow, self.availability):
            f *= 1 - v
        return f


@dataclass(frozen=True)
class Inverter:
    ac_kw: float
    efficiency: float = 0.96


@dataclass(frozen=True)
class PvSystem:
    watt_peak: float
    inverter: Inverter
    losses: Losses = field(default_factory=Losses)


def dc_ratio(irradiance: np.ndarray, temperature: np.ndarray, wind: np.ndarray, ventilated: bool) -> np.ndarray:
    """DC power per watt peak (Huld model for crystalline silicon with the PVGIS 5 coefficients)."""
    u0, u1 = VENTILATED if ventilated else FLUSH
    cell = temperature + irradiance / (u0 + u1 * wind)
    g = np.maximum(irradiance * SPECTRAL_GAIN, 1e-3)
    return np.maximum(np.asarray(pvlib.pvarray.huld(g, cell, 1.0, cell_type="csi")), 0.0)


def ac_power(dc_kw: np.ndarray, inv: Inverter) -> tuple[np.ndarray, np.ndarray]:
    """AC power and the part cut off by the inverter limit (PVWatts part-load curve)."""
    limit = inv.ac_kw / inv.efficiency
    load = np.maximum(dc_kw / limit, 1e-6)
    eff = inv.efficiency / 0.9637 * (-0.0162 * load - 0.0059 / load + 0.9858)
    ac = np.maximum(eff * dc_kw, 0.0)
    return np.minimum(ac, inv.ac_kw), np.maximum(ac - inv.ac_kw, 0.0)
