"""Accuracy gate 3: sun position and shadows against cases worked out by hand."""

import math

import numpy as np
import pandas as pd
import pytest

from solarengine.geometry import box_corners, build_manual
from solarengine.irradiance import Weather, sun_position
from solarengine.layout import Module, ModuleType, RoofObstacle
from solarengine.shading import Box, Tree, beam_loss, box_edges, chimney_edges, horizon, shade_model, sky_view

E = np.zeros(1)
MOD = ModuleType(1.134, 1.762, 450)
SQUARE = [(-10, -10), (10, -10), (10, 10), (-10, 10)]


def site(lat: float, lon: float) -> Weather:
    return Weather(lat, lon, 0, 2023, 0, E, E, E, E)


@pytest.mark.parametrize(
    ("when", "declination"),
    [("2023-06-21", 23.44), ("2023-12-22", -23.44), ("2023-03-20", 0.0), ("2023-09-23", 0.0)],
)
@pytest.mark.parametrize("lat", [48.0, 51.0, 54.0])
def test_noon_elevation_is_90_minus_latitude_plus_declination(when: str, declination: float, lat: float) -> None:
    minutes = pd.date_range(f"{when} 10:30", f"{when} 13:00", freq="1min", tz="UTC")
    az, zen = sun_position(minutes, site(lat, 10.0))
    top = int(np.argmin(zen))
    assert 90 - zen[top] == pytest.approx(90 - lat + declination, abs=0.3)
    assert az[top] == pytest.approx(180, abs=1.0)


def test_equinox_sunrise_is_due_east() -> None:
    minutes = pd.date_range("2023-03-20 04:00", "2023-03-20 07:00", freq="1min", tz="UTC")
    az, zen = sun_position(minutes, site(51.0, 10.0))
    assert az[int(np.argmin(np.abs(zen - 90)))] == pytest.approx(90, abs=1.0)


def test_wall_horizon() -> None:
    # Block 10 m high, front wall 10 m south of the point: 45 degrees straight ahead,
    # and at 30 degrees to the side the wall is 10 / cos(30) away.
    h = horizon(np.zeros((1, 3)), box_edges(Box(0, -15, 40, 10, 10)))[0]
    assert h[180] == pytest.approx(45.0, abs=0.01)
    assert h[210] == pytest.approx(math.degrees(math.atan(10 * math.cos(math.radians(30)) / 10)), abs=0.01)
    assert h[0] == 0
    # The front wall ends 20 m to the side: atan(20 / 10) = 63.4 degrees from south.
    assert h[180 + 63] > 0
    assert h[180 + 77] == 0


def test_tree_horizon() -> None:
    # Crown centre 8 m high, radius 2 m, 10 m away: atan(8/10) + asin(2 / sqrt(164)).
    h = horizon(np.zeros((1, 3)), np.zeros((0, 2, 3)), [Tree(0, 10, 10, 2)])[0]
    assert h[0] == pytest.approx(math.degrees(math.atan2(8, 10) + math.asin(2 / math.hypot(8, 10))), abs=0.01)
    half = math.degrees(math.asin(2 / 10))
    assert h[int(half)] > 0
    assert h[int(half) + 1] == 0


@pytest.mark.parametrize(("distance", "shaded"), [(0.95, True), (1.05, False)])
def test_chimney_shadow_length(distance: float, shaded: bool) -> None:
    # A chimney 1 m above a flat roof throws a 1 m shadow when the sun stands at 45 degrees.
    b = build_manual(SQUARE, "flat", 5)
    face = b.faces[0]
    x, y = face.to_uv(np.array([[0.0, 0.0, 5.0]]))[0]
    chimney = RoofObstacle("c", face.id, "chimney", x, y, 0.6, 0.6, 1.0)
    # Sun in the south, point north of the chimney; the shadow starts at the far (south) top edge line,
    # and its tip belongs to the near edge 0.3 m north of the centre.
    p = np.array([[0.0, 0.3 + distance, 5.0]])
    assert bool(horizon(p, chimney_edges(b, chimney))[0, 180] > 45) is shaded


def test_beam_loss_counts_the_shaded_part_double() -> None:
    b = build_manual(SQUARE, "flat", 5)
    m = Module("a", b.faces[0].id, 10, 10)
    # Wall 25 m south, top 25 m above the module: 45 degrees.
    model = shade_model(b, [m], MOD, [], [], [Box(0, -30, 60, 10, 30.1)])
    got = beam_loss(model, np.array([180.0, 180.0]), np.array([30.0, 60.0]))
    assert got.tolist() == [[1.0, 0.0]]
    quarter = type(model)(np.where(np.arange(4)[None, :, None] == 0, 50.0, 0.0) * np.ones((1, 4, 360)), np.ones(1))
    assert beam_loss(quarter, np.array([180.0]), np.array([30.0])).tolist() == [[0.5]]


def test_sky_view_of_half_a_sky() -> None:
    hor = np.zeros((1, 360))
    hor[0, 90:270] = 90
    up = np.array([0, 0, 1.0])
    assert sky_view(hor, up)[0] == pytest.approx(0.5, abs=0.01)
    assert sky_view(np.full((1, 360), 30.0), up)[0] == pytest.approx(math.cos(math.radians(30)) ** 2, abs=0.01)


def test_own_ridge_does_not_shade_the_face_in_front() -> None:
    b = build_manual([tuple(p) for p in box_corners(0, 0, 10, 8, 0)], "gable", 5, 40, 180)
    south = min(b.faces, key=lambda f: abs(f.azimuth - 180))
    model = shade_model(b, [Module("a", south.id, 5, 2.5)], MOD, [], [], [])
    assert model.sky[0] == pytest.approx(1.0, abs=0.002)
