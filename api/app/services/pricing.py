"""Prices come from the active price list. The browser never sends a price for the system."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import CatalogItem, PriceList

VAT = 0.19
VAT_FREE_KWP = 30.0  # § 12 Abs. 3 UStG: conditions count as met up to 30 kW(peak)


def active_price_list(db: Session) -> PriceList:
    today = datetime.now(UTC).date()
    row = db.scalar(
        select(PriceList).where(PriceList.valid_from <= today).order_by(PriceList.valid_from.desc(), PriceList.created_at.desc())
    )
    if row is None:
        raise RuntimeError("no price list")
    return row


def pick_inverter(db: Session, kwp: float) -> CatalogItem:
    """Smallest inverter with at least 80 % of the module power."""
    items = sorted(
        db.scalars(select(CatalogItem).where(CatalogItem.kind == "inverter", CatalogItem.is_active)), key=lambda i: i.data["ac_kw"]
    )
    return next((i for i in items if i.data["ac_kw"] >= 0.8 * kwp), items[-1])


def quote_lines(p: PriceList, segment: str, kwp: float, flat_roof: bool, battery_kwh: float) -> dict[str, Any]:
    """Net lines, VAT and total. Homes: 0 % VAT up to 30 kWp. Businesses see net amounts."""
    d = p.data
    done = pv = 0.0
    for t in d["pv_tiers"]:
        part = max(0.0, min(kwp, t["to_kwp"]) - done)
        pv += part * t["eur_per_kwp"]
        done += part
    lines = [{"key": "base", "net": d["base_eur"]}, {"key": "pv", "net": round(pv, 2), "qty": round(kwp, 2), "unit": "kWp"}]
    if flat_roof:
        lines.append({"key": "flat_mount", "net": round(kwp * d["flat_mount_per_kwp"], 2)})
    if battery_kwh > 0:
        lines.append(
            {"key": "battery", "net": round(d["battery_base"] + battery_kwh * d["battery_per_kwh"], 2), "qty": battery_kwh, "unit": "kWh"}
        )
    net = round(sum(float(line["net"]) for line in lines), 2)
    if segment == "business":
        rate, basis = 0.0, "net_business"
    elif kwp <= VAT_FREE_KWP:
        rate, basis = 0.0, "zero_rate"
    else:
        rate, basis = VAT, "standard_above_30"
    vat = round(net * rate, 2)
    return {
        "lines": lines,
        "net": net,
        "vat_rate": rate,
        "vat_basis": basis,
        "vat": vat,
        "total": round(net + vat, 2),
        "price_list": p.code,
    }


def for_quote(cost: dict[str, Any], kwp: float) -> dict[str, Any]:
    """A quote always states VAT, also for businesses that see net amounts in the calculator. Up to 30 kWp the zero rate applies to both."""
    rate = 0.0 if kwp <= VAT_FREE_KWP else VAT
    vat = round(cost["net"] * rate, 2)
    return cost | {
        "vat_rate": rate, "vat_basis": "standard" if rate else "zero_rate", "vat": vat, "total": round(cost["net"] + vat, 2),
    }  # fmt: skip
