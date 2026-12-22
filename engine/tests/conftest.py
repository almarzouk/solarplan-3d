import json
from pathlib import Path

import numpy as np
import pytest

from solarengine.irradiance import Weather

FIX = Path(__file__).parent / "fixtures" / "pvgis"
SITES = json.loads((FIX / "sites.json").read_text())


def load_weather(name: str) -> Weather:
    m = SITES[name]
    z = np.load(FIX / f"{name}.npz")
    return Weather(m["lat"], m["lon"], m["elevation"], m["years"][0], int(m["first"][-2:]), z["gb"], z["gd"], z["t2m"], z["ws"])


@pytest.fixture(scope="session")
def bonn() -> Weather:
    return load_weather("bonn")
