import pytest
from sqlalchemy import select

from app.core.db import session_scope
from app.models import PriceList, TariffVersion
from app.services import pricing, tariffs


def version(code: str) -> TariffVersion:
    with session_scope() as db:
        t = db.scalar(select(TariffVersion).where(TariffVersion.code == code))
        assert t is not None
        db.expunge(t)
        return t


def test_size_steps_are_blended() -> None:
    a = tariffs.apply(version("EEG2023-2026H2"), 25, False)
    assert a.feed_in.ct_per_kwh == pytest.approx((10 * 7.70 + 15 * 6.66) / 25)
    assert a.export_cap == 0.6
    assert a.fallback == a.feed_in


@pytest.mark.parametrize(
    ("kwp", "kind", "ct", "cap_when_controllable"),
    [
        (19.99, "fixed", 7.0, None),
        (20.0, "market_value", 4.508 - 0.7, 0.5),
        (49.9, "market_value", 4.508 - 0.7, 0.5),
        (50.0, "direct", 6.2 * 0.85 - 0.5, 0.5),
        (99.9, "direct", 6.2 * 0.85 - 0.5, 0.5),
        (100.0, "direct", 6.2 * 0.85 - 0.5, None),
    ],
)
def test_eeg_2027_segments(kwp, kind, ct, cap_when_controllable) -> None:
    a = tariffs.apply(version("EEG2027-2027H1"), kwp, True)
    assert a.info["kind"] == kind
    assert a.feed_in.ct_per_kwh == pytest.approx(ct)
    assert a.export_cap == cap_when_controllable
    assert a.fallback.ct_per_kwh == 0


def test_statutory_steps_of_the_reference_value() -> None:
    """§ 49: minus 1 % every six months from 1 Aug 2027, rounded to two digits, then minus 1 ct (§ 53)."""
    value = 8.00
    for code in ("EEG2027-2027H2", "EEG2027-2028H1", "EEG2027-2028H2"):
        value = round(value * 0.99, 2)
        assert version(code).rules["segments"][0]["ct"] == pytest.approx(value - 1)


def test_vat_rules() -> None:
    with session_scope() as db:
        p = db.scalar(select(PriceList))
        assert p is not None
        assert pricing.quote_lines(p, "home", 30.0, False, 0)["vat"] == 0
        above = pricing.quote_lines(p, "home", 30.5, False, 0)
        assert above["vat"] == pytest.approx(above["net"] * 0.19, abs=0.01)
        assert pricing.quote_lines(p, "business", 60, True, 0)["vat_basis"] == "net_business"
        assert pricing.pick_inverter(db, 9.9).data["ac_kw"] == 8
