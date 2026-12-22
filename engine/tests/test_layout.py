import math

import numpy as np
import pytest
from shapely.geometry import Polygon

from solarengine.geometry import angle_diff, box_corners, build_manual
from solarengine.layout import (
    FillRequest,
    Module,
    ModuleType,
    RoofObstacle,
    Rules,
    fill,
    footprint,
    orientation,
    validate,
    winter_row_gap,
)

MOD = ModuleType(1.134, 1.762, 450)
RECT = [tuple(p) for p in box_corners(0, 0, 11, 9, 0)]


def south(b):
    return min(b.faces, key=lambda f: abs(f.azimuth - 180))


def test_fill_reaches_the_best_grid_count() -> None:
    b = build_manual(RECT, "gable", 5, 38, 180)
    f = south(b)
    free_w, free_h = 11 - 0.6, 4.5 / math.cos(math.radians(38)) - 0.6
    portrait = int((free_w + 0.02) // 1.154) * int((free_h + 0.02) // 1.782)
    landscape = int((free_w + 0.02) // 1.782) * int((free_h + 0.02) // 1.154)
    mods = fill(b, f, None, [], MOD, Rules(), FillRequest())
    assert len(mods) == max(portrait, landscape)
    assert validate(b, [], mods, MOD, Rules()) == []


@pytest.mark.parametrize("roof", ["gable", "hip", "mono"])
@pytest.mark.parametrize("azimuth", [180, 143, 262])
def test_every_automatic_layout_is_valid(roof: str, azimuth: float) -> None:
    fp = [tuple(p) for p in box_corners(0, 0, 12, 9, 180 - azimuth)]
    b = build_manual(fp, roof, 4, 32, azimuth)
    obs = [RoofObstacle("w", "R1", "window", 4, 2.5, 0.8, 1.2), RoofObstacle("c", "R1", "chimney", 7, 3, 0.6, 0.6, 1.2)]
    total = 0
    for f in b.faces:
        mods = fill(b, f, None, obs, MOD, Rules(), FillRequest(prefix=f.id))
        total += len(mods)
        assert validate(b, obs, mods, MOD, Rules()) == []
    assert total > 15


@pytest.mark.parametrize("mode", ["south", "eastwest"])
@pytest.mark.parametrize("align", ["building", "compass"])
@pytest.mark.parametrize("azimuth", [180, 155])
def test_flat_roof_modes(mode: str, align: str, azimuth: float) -> None:
    fp = [tuple(p) for p in box_corners(0, 0, 24, 16, 180 - azimuth)]
    b = build_manual(fp, "flat", 6, azimuth=azimuth)
    f = b.faces[0]
    mods = fill(b, f, None, [], MOD, Rules(), FillRequest(mode=mode, align=align, latitude=51))
    assert len(mods) > 40
    assert validate(b, [], mods, MOD, Rules()) == []
    want = (
        ([180] if mode == "south" else [90, 270])
        if align == "compass"
        else ([azimuth] if mode == "south" else [azimuth + 90, azimuth - 90])
    )
    for m in mods:
        tilt, az = orientation(f, m)
        assert tilt == pytest.approx(13)
        assert min(angle_diff(az, w) for w in want) < 0.01


def test_winter_row_gap_by_hand() -> None:
    # Latitude 51: noon sun at 90 - 51 - 23.44 = 15.56 degrees on 21 December.
    assert winter_row_gap(0.255, 51) == pytest.approx(0.255 / math.tan(math.radians(15.56)))


def test_drawn_area_target_and_kept_modules() -> None:
    b = build_manual(RECT, "gable", 5, 38, 180)
    f = south(b)
    area = Polygon([(1, 1), (6, 1), (6, 5), (1, 5)])
    part = fill(b, f, area, [], MOD, Rules(), FillRequest())
    assert 0 < len(part) < 12
    assert all(area.buffer(0.01).contains(footprint(m, MOD)) for m in part)
    assert len(fill(b, f, None, [], MOD, Rules(), FillRequest(max_modules=5))) == 5
    rest = fill(b, f, None, [], MOD, Rules(), FillRequest(keep=part, prefix="N"))
    assert rest and validate(b, [], part + rest, MOD, Rules()) == []


def test_violations_are_reported() -> None:
    b = build_manual(RECT, "gable", 5, 38, 180)
    f = south(b).id
    mods = [
        Module("out", f, 0.2, 2),
        Module("a", f, 2.5, 2),
        Module("b", f, 3.0, 2),
        Module("t", f, 8, 2, tilt=15),
        Module("x", "R9", 1, 1),
        Module("w", f, 5.6, 2),
    ]
    obs = [RoofObstacle("o", f, "window", 5.6, 2, 0.8, 1.2)]
    got = {(v.module, v.code) for v in validate(b, obs, mods, MOD, Rules())}
    assert got == {
        ("out", "outside"),
        ("a", "overlap"),
        ("b", "overlap"),
        ("t", "tilt_on_pitched"),
        ("x", "unknown_face"),
        ("w", "obstacle"),
    }


def test_party_wall_distance() -> None:
    b = build_manual(RECT, "gable", 5, 38, 180, party_edges=(1,))
    f = south(b)
    mods = fill(b, f, None, [], MOD, Rules(party_wall=1.25), FillRequest())
    right = max((f.to_xyz(np.asarray(footprint(m, MOD).exterior.coords))[:, 0]).max() for m in mods)
    assert b.footprint[1][0] - right >= 1.25 - 1e-6
    moved = [Module(m.id, m.face, m.x + 1.0, m.y, m.rot, m.portrait) for m in mods]
    assert any(v.code == "outside" for v in validate(b, [], moved, MOD, Rules(party_wall=1.25)))
