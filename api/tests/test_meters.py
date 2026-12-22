from datetime import UTC, datetime, timedelta

import numpy as np
import pytest
from conftest import filled, signed_in, simulated
from sqlalchemy import update

from app.core.db import session_scope
from app.core.errors import AppError
from app.models import MeterUpload
from app.services import meters, simulations

STEP = timedelta(minutes=15)


def csv(start: datetime, n: int = 35_040, value=lambda t: "4,0", stamp="{:%d.%m.%Y %H:%M}", head="Zeit;kW") -> bytes:
    return "\n".join([head, *(f"{stamp.format(start + i * STEP)};{value(start + i * STEP)}" for i in range(n))]).encode()


def upload(c, raw: bytes, unit: str = "kw"):
    return c.post("/api/v1/meter-uploads", files={"file": ("x.csv", raw, "text/csv")}, data={"unit": unit})


def test_units() -> None:
    raw = csv(datetime(2025, 1, 1))
    assert meters.parse(raw, "kw").annual_kwh == pytest.approx(4 * 8760)
    assert meters.parse(raw, "kwh").annual_kwh == pytest.approx(4 * 35_040)


@pytest.mark.parametrize(
    ("text", "comma", "value"),
    [
        ("1.234,5", True, 1234.5),
        ("0,25", True, 0.25),
        ("1.234", True, 1234),
        ("1.234", False, 1.234),
        ("7", False, 7),
        ("1.234.567", False, 1234567),
    ],
)
def test_numbers(text, comma, value) -> None:
    assert meters.number(text, comma) == value


def test_thousands_dot_in_a_german_file() -> None:
    m = meters.parse(csv(datetime(2025, 1, 1), value=lambda t: "1.200" if t.month == 1 else "99,5"), "kw")
    assert m.peak_kw == pytest.approx(1200)


@pytest.mark.parametrize("text", ["", "1,2,3", "abc", "=1+1", "nan", "1e9"])
def test_bad_numbers(text) -> None:
    with pytest.raises(ValueError):
        meters.number(text, False)


def test_values_stay_on_their_weekday_when_the_file_spans_two_years() -> None:
    """Power 9 kW on Sundays, 1 kW otherwise; July to June."""
    m = meters.parse(csv(datetime(2024, 7, 1), value=lambda t: "9" if t.weekday() == 6 else "1"), "kw")
    days = m.values.reshape(365, 96).mean(axis=1) * 4
    sunday = np.array([(m.first_weekday + d) % 7 == 6 for d in range(365)])
    assert np.allclose(days[sunday], 9) and np.allclose(days[~sunday], 1)


def test_end_stamped_files_start_at_midnight() -> None:
    m = meters.parse(csv(datetime(2025, 1, 1, 0, 15), value=lambda t: "8" if (t.hour, t.minute) == (0, 15) else "0,1"), "kw")
    assert m.values.reshape(365, 96)[10].argmax() == 0


def test_local_time_with_clock_change() -> None:
    """A file in real local time: the hour of 30 March is missing, the one of 26 October comes twice."""
    from zoneinfo import ZoneInfo

    t = datetime(2024, 12, 31, 23, tzinfo=UTC)
    rows = [f"{(t + i * STEP).astimezone(ZoneInfo('Europe/Berlin')):%Y-%m-%d %H:%M};2.0" for i in range(35_040)]
    m = meters.parse("\n".join(["t;kW", *rows]).encode(), "kw")
    assert m.filled == 4
    assert m.annual_kwh == pytest.approx(2 * 8760)


@pytest.mark.parametrize(
    ("raw", "code"),
    [
        (b"hello", "meter_not_csv"),
        (b"\x00\x01;;", "meter_not_csv"),
        (csv(datetime(2025, 1, 1), 3000), "meter_too_short"),
        (csv(datetime(2025, 1, 1), 70_000), "meter_too_long"),
        (csv(datetime(2025, 1, 1), value=lambda t: "-1"), "meter_bad_value"),
        (csv(datetime(2025, 1, 1), value=lambda t: "=cmd" if t.day == 9 else "1"), "meter_bad_line"),
        (csv(datetime(2025, 1, 1), value=lambda t: "0"), "meter_empty"),
        ("\n".join(["t;v", *(f"{datetime(2022, 1, 1) + timedelta(hours=i):%d.%m.%Y %H:%M};1" for i in range(35_000))]).encode(), "meter_wrong_step"),
        (b"a;b\n" + b"1;2\n" * 1_100_000, "meter_too_large"),
    ],
)  # fmt: skip
def test_bad_files(raw, code) -> None:
    with pytest.raises(AppError) as e:
        meters.parse(raw, "kw")
    assert e.value.code == code


def test_upload_drives_the_simulation(client) -> None:
    m = upload(client, client.get("/api/v1/meter-uploads/example.csv").content).json()
    p = filled(client, 12, segment="business", demand={"kind": "meter", "meter_id": m["id"], "annual_kwh": 500})
    got = simulated(client, p)
    assert got["result"]["load_kwh"]["mean"] == pytest.approx(m["annual_kwh"], rel=0.01)
    assert got["result"]["assumptions"]["load_profiles"] == "upload"


def test_only_the_owner_can_use_an_upload_and_it_expires(client) -> None:
    raw = csv(datetime(2025, 1, 1))
    owner, other = signed_in("kunde"), signed_in("kunde2")
    m = upload(owner, raw).json()
    p = filled(client, 4, segment="business", demand={"kind": "meter", "meter_id": m["id"]})
    for c in (client, other):
        assert c.post("/api/v1/simulations", json=p).json()["code"] == "meter_gone"
    assert owner.post("/api/v1/simulations", json=p).status_code == 202
    with session_scope() as db:
        db.execute(update(MeterUpload).values(expires_at=datetime(2020, 1, 1, tzinfo=UTC)))
        db.commit()
        simulations.cleanup(db)
        assert db.query(MeterUpload).count() == 0
    assert owner.post("/api/v1/simulations", json=p).json()["code"] == "meter_gone"
