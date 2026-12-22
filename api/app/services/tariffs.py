"""Feed-in rules for one system: which tariff version applies, what is paid, how much may be fed in."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Any

from solarengine.finance import FeedIn
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import TariffVersion


@dataclass(frozen=True)
class Applied:
    version: TariffVersion
    feed_in: FeedIn
    fallback: FeedIn  # pending rules pay nothing until they are approved
    export_cap: float | None
    info: dict[str, Any]


def find(db: Session, commissioning: date) -> TariffVersion:
    v = db.scalar(
        select(TariffVersion)
        .where(TariffVersion.is_active, TariffVersion.valid_from <= commissioning, TariffVersion.valid_to >= commissioning)
        .order_by(TariffVersion.valid_from.desc())
    )
    if v is None:
        raise AppError(422, "no_tariff", "Für dieses Inbetriebnahmedatum ist keine Einspeiseregel hinterlegt.")
    return v


def apply(v: TariffVersion, kwp: float, controllable: bool) -> Applied:
    r = v.rules
    years = int(r.get("years", 20))
    if "tiers" in r:
        ct, below, kind = _blend(r["tiers"], kwp), 0.0, "fixed"
        seg: dict[str, Any] = {"cap": r.get("cap"), "cap_permanent": False}
    else:
        seg = next((s for s in r["segments"] if kwp < s["below_kw"]), r["segments"][-1])
        kind = seg["kind"]
        if kind == "fixed":
            ct = seg["ct"]
        elif kind == "market_value":
            ct = min(seg["market_value_ct"], seg.get("max_ct", 10.0)) - seg["deduction_ct"]
        elif kind == "direct":
            # Sliding premium: market value plus premium adds up to the reference value while it is above the market.
            paid = max(seg["reference_ct"], seg["market_value_ct"]) * (1 - seg.get("negative_price_share", 0.0))
            ct = paid - seg["service_ct"]
        else:
            ct = 0.0
        below = seg.get("service_eur_per_year", 0.0)
    ct = max(ct, 0.0)
    cap = seg.get("cap")
    if cap is not None and controllable and not seg.get("cap_permanent", False):
        cap = None
    feed = FeedIn(ct, years, float(r.get("after_ct", 0.0)), float(below))
    pending = v.status == "pending_approval"
    fallback = FeedIn(0.0, years, 0.0, 0.0) if pending else feed
    info = {
        "code": v.code, "name": v.name, "status": v.status, "kind": kind, "ct_per_kwh": round(ct, 3), "years": years,
        "export_cap": cap, "cap_permanent": bool(seg.get("cap_permanent", False)), "source_url": v.source_url, "note": v.note,
        "details": {k: seg[k] for k in ("market_value_ct", "deduction_ct", "reference_ct", "service_ct", "service_eur_per_year", "negative_price_share") if k in seg},
    }  # fmt: skip
    return Applied(v, feed, fallback, cap, info)


def _blend(tiers: list[dict[str, float]], kwp: float) -> float:
    """Size steps are paid in proportion, not all at the rate of the last step."""
    done = total = 0.0
    for t in tiers:
        part = max(0.0, min(kwp, t["to_kw"]) - done)
        total += part * t["ct"]
        done += part
    return total / done if done else 0.0
