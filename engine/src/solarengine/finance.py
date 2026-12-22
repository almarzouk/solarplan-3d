"""20-year cash flow, payback and internal rate of return. Tariffs come in as data, never from this file."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class FeedIn:
    """Payment for exported electricity in ct/kWh, already blended over the size steps of the tariff."""

    ct_per_kwh: float
    years: int = 20
    after_ct_per_kwh: float = 0.0
    marketing_cost_per_year: float = 0.0


@dataclass(frozen=True)
class FinanceInput:
    investment: float
    price_ct_per_kwh: float  # energy price only: the fixed charge does not fall
    feed_in: FeedIn
    maintenance_rate: float = 0.015  # of the investment, per year
    price_increase: float = 0.0
    inverter_replacement: float = 0.0
    inverter_year: int = 13
    years: int = 20


@dataclass(frozen=True)
class YearRow:
    year: int
    self_used_kwh: float
    exported_kwh: float
    savings: float
    feed_in: float
    costs: float
    net: float
    cumulative: float


@dataclass(frozen=True)
class FinanceResult:
    rows: list[YearRow]
    payback_years: float | None
    irr: float | None
    total_gain: float
    cost_per_kwh: float | None  # Stromgestehungskosten in ct


def irr(flows: list[float]) -> float | None:
    """Rate where the present value is zero (bisection between -50 % and +100 %)."""

    def value(rate: float) -> float:
        return sum(f / (1 + rate) ** i for i, f in enumerate(flows))

    lo, hi = -0.5, 1.0
    if value(lo) < 0 or value(hi) > 0 or flows[0] >= 0:
        return None
    for _ in range(100):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if value(mid) > 0 else (lo, mid)
    return (lo + hi) / 2


def cash_flow(inp: FinanceInput, self_used: tuple[float, float], exported: tuple[float, float]) -> FinanceResult:
    """Yearly balance. Energies are given for the first and the last year (ageing); years between are interpolated."""
    rows: list[YearRow] = []
    total = -inp.investment
    payback: float | None = None
    produced = 0.0
    costs_sum = inp.investment
    for y in range(1, inp.years + 1):
        k = (y - 1) / max(inp.years - 1, 1)
        own = self_used[0] + (self_used[1] - self_used[0]) * k
        out = exported[0] + (exported[1] - exported[0]) * k
        savings = own * inp.price_ct_per_kwh / 100 * (1 + inp.price_increase) ** (y - 1)
        paid = y <= inp.feed_in.years
        income = out * (inp.feed_in.ct_per_kwh if paid else inp.feed_in.after_ct_per_kwh) / 100
        costs = inp.investment * inp.maintenance_rate + (inp.feed_in.marketing_cost_per_year if paid else 0.0)
        if y == inp.inverter_year:
            costs += inp.inverter_replacement
        net = savings + income - costs
        if payback is None and total < 0 <= total + net:
            payback = y - 1 + (-total / net)
        elif total + net < 0:
            payback = None  # a later replacement pushed the balance below zero again
        total += net
        produced += own + out
        costs_sum += costs
        rows.append(YearRow(y, own, out, savings, income, costs, net, total))
    return FinanceResult(
        rows, payback, irr([-inp.investment] + [r.net for r in rows]), total, costs_sum / produced * 100 if produced else None
    )
