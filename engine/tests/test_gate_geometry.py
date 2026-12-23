"""Accuracy gate 2: area, pitch and azimuth within 1 % and 1 degree of surfaces with known dimensions."""

import math

import numpy as np
import pytest

from solarengine.geometry import GeometryError, angle_diff, box_corners, build_from_surfaces, build_manual


def rect(length: float, width: float, azimuth: float):
    """Rectangle whose long side is the eave; the eave faces `azimuth`."""
    return [tuple(p) for p in box_corners(3, -2, length, width, 180 - azimuth)]


def close(face, area: float, pitch: float, azimuth: float) -> None:
    assert face.area == pytest.approx(area, rel=0.01)
    assert abs(face.pitch - pitch) <= 1
    assert angle_diff(face.azimuth, azimuth) <= 1


@pytest.mark.parametrize("azimuth", [0, 37, 90, 180, 200, 271, 359])
@pytest.mark.parametrize("pitch", [10, 38, 52])
def test_gable(azimuth: float, pitch: float) -> None:
    b = build_manual(rect(11, 8, azimuth), "gable", 5.5, pitch, azimuth)
    assert len(b.faces) == 2
    area = 11 * 4 / math.cos(math.radians(pitch))
    front = min(b.faces, key=lambda f: angle_diff(f.azimuth, azimuth))
    back = max(b.faces, key=lambda f: angle_diff(f.azimuth, azimuth))
    close(front, area, pitch, azimuth)
    close(back, area, pitch, azimuth + 180)
    assert b.height == pytest.approx(5.5 + 4 * math.tan(math.radians(pitch)))


@pytest.mark.parametrize("azimuth", [15, 180, 300])
def test_mono_flat_and_hip(azimuth: float) -> None:
    mono = build_manual(rect(9, 6, azimuth), "mono", 3, 12, azimuth)
    close(mono.faces[0], 54 / math.cos(math.radians(12)), 12, azimuth)
    flat = build_manual(rect(20, 15, azimuth), "flat", 6, azimuth=azimuth)
    close(flat.faces[0], 300, 0, azimuth)
    hip = build_manual(rect(12, 8, azimuth), "hip", 5, 30)
    # Trapezoid (12 + 4) / 2 * slope and triangle 8 / 2 * slope, slope = 4 / cos(30)
    slope = 4 / math.cos(math.radians(30))
    assert [f.area for f in hip.faces] == pytest.approx([8 * slope] * 2 + [4 * slope] * 2, rel=0.01)
    assert all(abs(f.pitch - 30) <= 1 for f in hip.faces)
    assert min(angle_diff(f.azimuth, azimuth) for f in hip.faces) <= 1


def test_l_shaped_footprint_keeps_plan_area() -> None:
    ell = [(0, 0), (12, 0), (12, 7), (6, 7), (6, 11), (0, 11)]
    b = build_manual(ell, "gable", 4, 35, 180)
    assert sum(f.area for f in b.faces) * math.cos(math.radians(35)) == pytest.approx(12 * 7 + 6 * 4, rel=0.01)


def test_walls_close_the_building() -> None:
    b = build_manual(rect(11, 8, 180), "gable", 5, 40, 180)
    ridge = 5 + 4 * math.tan(math.radians(40))
    area = sum(np.linalg.norm(np.cross(w[1] - w[0], w[2] - w[0]) + np.cross(w[2] - w[0], w[3] - w[0])) / 2 for w in b.walls)
    assert area == pytest.approx(2 * 11 * 5 + 2 * 8 * (5 + ridge) / 2, rel=0.01)


def test_face_frame_round_trip() -> None:
    f = build_manual(rect(11, 8, 215), "gable", 5, 40, 215).faces[0]
    uv = f.to_uv(f.polygon)
    assert np.allclose(f.to_xyz(uv), f.polygon, atol=1e-9)
    assert uv.min() == pytest.approx(0, abs=1e-9)
    assert np.allclose(np.cross(f.u, f.v), f.n)


def test_corrections_of_a_measured_model() -> None:
    src = build_manual(rect(10, 8, 180), "gable", 5, 30, 180)
    factor = math.tan(math.radians(42)) / math.tan(math.radians(30))
    b = build_from_surfaces([f.polygon.tolist() for f in src.faces], [w.tolist() for w in src.walls], rect(10, 8, 180), 0.5, factor)
    assert all(abs(f.pitch - 42) < 0.01 for f in b.faces)
    assert min(f.polygon[:, 2].min() for f in b.faces) == pytest.approx(5.5)


@pytest.mark.parametrize(
    ("points", "roof", "pitch", "code"),
    [
        ([(0, 0), (5, 5), (5, 0), (0, 5)], "flat", 0, "invalid_footprint"),
        ([(0, 0), (5, 0), (0, 5)], "hip", 30, "hip_needs_rectangle"),
        ([(0, 0), (5, 0), (5, 5), (0, 5)], "gable", 85, "invalid_pitch"),
    ],
)
def test_invalid_buildings(points, roof, pitch, code) -> None:
    with pytest.raises(GeometryError) as e:
        build_manual(points, roof, 5, pitch)
    assert e.value.code == code


def test_step_in_a_roof_is_a_wall() -> None:
    """Surveys count the upright strip between two roof heights as roof. Nothing can be mounted on it."""
    low = [[0, 0, 5.0], [5, 0, 5.0], [5, 8, 5.0], [0, 8, 5.0]]
    high = [[5, 0, 5.6], [10, 0, 5.6], [10, 8, 5.6], [5, 8, 5.6]]
    step = [[5, 0, 5.0], [5, 8, 5.0], [5, 8, 5.6], [5, 0, 5.6]]
    b = build_from_surfaces([low, high, step], [], [(0, 0), (10, 0), (10, 8), (0, 8)])
    assert sorted(f.area for f in b.faces) == pytest.approx([40, 40])
    assert all(np.isfinite(f.u).all() and f.is_flat for f in b.faces)
    assert [w.tolist() for w in b.walls] == [step]


def test_triangulated_roof_becomes_one_face_per_slope() -> None:
    """A 10 x 8 m gable (40 degrees) cut into triangles with one corner 4 cm off."""
    from solarengine.geometry import build_from_surfaces

    h = 5 + 4 * math.tan(math.radians(40))
    a, b, c, d = [0, 0, 5.0], [10, 0, 5.04], [10, 8, 5.0], [0, 8, 5.0]
    r1, r2 = [0, 4, h], [10, 4, h]
    built = build_from_surfaces([[a, b, r2], [a, r2, r1], [c, d, r1], [c, r1, r2]], [], [(0, 0), (10, 0), (10, 8), (0, 8)])
    assert len(built.faces) == 2
    for f in built.faces:
        assert f.area == pytest.approx(40 / math.cos(math.radians(40)), rel=0.01)
        assert f.pitch == pytest.approx(40, abs=1)
        assert min(abs(f.azimuth - 180), abs(f.azimuth), abs(f.azimuth - 360)) < 1
