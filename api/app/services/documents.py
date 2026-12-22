"""PDF documents (Typst) and the roof plan (SVG).

User text reaches Typst only as JSON data, never as markup, and the compiler sees nothing but the template folder.
"""

from __future__ import annotations

import json
import re
from datetime import UTC, date, datetime
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy as np
import typst
from solarengine import layout

from .layouts import Context

ASSETS = Path(__file__).parents[1] / "assets"
LONG_WORD = re.compile(r"\S{24}(?=\S)")
COMPANY = {"name": "Mertenhof Solar GmbH", "street": "Musterstraße 1", "town": "53111 Bonn", "email": "kontakt@mertenhof-solar.example"}


@lru_cache
def _fonts() -> typst.Fonts:
    return typst.Fonts(include_system_fonts=False, include_embedded_fonts=False, font_paths=[str(ASSETS / "fonts")])


def _soft(value: Any) -> Any:
    """Long words get invisible places to break, so that no text runs over its neighbour or off the page."""
    if isinstance(value, str):
        return LONG_WORD.sub("\\g<0>\u200b", value)
    if isinstance(value, dict):
        return {k: _soft(v) for k, v in value.items()}
    return [_soft(v) for v in value] if isinstance(value, list) else value


def _pdf(template: str, data: dict[str, Any], plan: str = "") -> bytes:
    out = typst.compile(
        str(ASSETS / template), root=str(ASSETS), font_paths=_fonts(), format="pdf", timestamp=datetime.now(UTC).replace(microsecond=0),
        sys_inputs={"data": json.dumps(_soft(data) | {"company": COMPANY}, ensure_ascii=False), "plan": plan},
    )  # fmt: skip
    assert isinstance(out, bytes)
    return out


def de_date(iso: str) -> str:
    return date.fromisoformat(iso[:10]).strftime("%d.%m.%Y")


def de_num(v: float, digits: int = 0) -> str:
    return f"{v:,.{digits}f}".translate(str.maketrans(",.", ".,"))


LINES = {"base": "Planung, Gerüst, Elektroarbeiten, Anmeldung beim Netzbetreiber", "pv": "Module, Wechselrichter, Montagesystem und Montage", "flat_mount": "Aufständerung für das Flachdach", "battery": "Batteriespeicher mit Einbau"}  # fmt: skip
VAT_NOTES = {
    "zero_rate": "Umsatzsteuer 0 % nach § 12 Abs. 3 UStG. Bis 30 kWp gelten die Voraussetzungen als erfüllt.",
    "standard": "Umsatzsteuer 19 %, weil die Anlage größer als 30 kWp ist.",
}


def quote_pdf(q: dict[str, Any], plan: str) -> bytes:
    """The same frozen data the customer sees on the page, with numbers and dates written out in German."""
    c, f, a, t = q["cost"], q["figures"], q["assumptions"], q["tariff"]

    def spread(key: str, factor: float, unit: str, digits: int = 0) -> list[str]:
        v = f[key]
        if v["mean"] is None:
            return ["nicht innerhalb von 20 Jahren", ""]
        span = (
            ""
            if v["low"] is None or v["high"] is None
            else f"{de_num(v['low'] * factor, digits)} bis {de_num(v['high'] * factor, digits)} {unit}"
        )
        return [f"{de_num(v['mean'] * factor, digits)} {unit}", span]

    parts = [
        [f"{q['module_count']} ×", q["module"]["name"]],
        ["1 ×", q["inverter"]["name"]],
        *([["1 ×", f"LFP-Speicher {de_num(q['battery_kwh'], 1)} kWh"]] if q["battery_kwh"] else []),
    ]
    status = {"in_force": "in Kraft", "pending_approval": "beschlossen, EU-Genehmigung steht aus", "unverified": "nicht geprüft"}[
        t["status"]
    ]
    setback = "" if a["setback"]["confirmed"] else " Die Abstände zu Dachrand und Nachbarn sind Vorsichtswerte."
    return _pdf(
        "quote.typ",
        {
            **{k: q[k] for k in ("number", "customer", "site", "planner", "note", "design_version")},
            "date": de_date(q["date"]), "valid_until": de_date(q["valid_until"]), "kwp": de_num(q["kwp"], 2), "parts": parts,
            "lines": [[LINES[x["key"]], de_num(x["net"], 2)] for x in c["lines"]],
            "net": de_num(c["net"], 2), "vat": de_num(c["vat"], 2), "vat_rate": de_num(c["vat_rate"] * 100), "total": de_num(c["total"], 2),
            "vat_note": VAT_NOTES[c["vat_basis"]], "consumer": q["segment"] == "home",
            "figures": [
                ["Solarstrom im Jahr", *spread("pv_kwh", 1, "kWh")],
                ["Eigenverbrauch", *spread("self_consumption", 100, "%")],
                ["Autarkie", *spread("autarky", 100, "%")],
                ["Amortisation", *spread("payback_years", 1, "Jahre", 1)],
            ],
            "basis": [
                f"Schätzung mit den Wetterjahren {a['weather']['years'][0]} bis {a['weather']['years'][1]} (PVGIS). Die Spanne zeigt das schwächste und das stärkste Ergebnis, keine Garantie.",
                f"Strompreis {de_num(a['price_ct'], 1)} ct/kWh, Preisanstieg {de_num(a['price_increase'] * 100, 1)} % im Jahr, Inbetriebnahme {de_date(a['commissioning'])}.",
                f"Einspeisung: {t['name']}, {de_num(t['ct_per_kwh'], 2)} ct/kWh über {t['years']} Jahre ({status}).",
                ("Das Dach ist vermessen und bestätigt." if q["measured"] else "Vor der Montage messen wir das Dach nach. Weicht es ab, erhalten Sie ein neues Angebot.") + setback,
                f"Rechenkern {a['engine_version']}, Preisliste {c['price_list']}, Tarif {t['code']}, Entwurf Version {q['design_version']}.",
            ],
        },
        plan,
    )  # fmt: skip


def protocol_pdf(p: dict[str, Any]) -> bytes:
    rows = [
        [
            s["name"],
            str(s["modules"]),
            de_num(s["voc"], 1),
            de_num(s["isc"], 2),
            de_num(s["insulation"], 1),
            "richtig" if s["polarity_ok"] else "falsch",
        ]
        for s in p["strings"]
    ]
    return _pdf(
        "protocol.typ",
        p | {"kwp": de_num(p["kwp"], 2), "strings": rows, "commissioned_on": de_date(p["commissioned_on"]), "registration_due": de_date(p["registration_due"]),
             "finished_at": de_date(p["finished_at"]), "meter_reading": de_num(p["meter_reading"], 1), "battery": de_num(p["battery_kwh"], 1) if p["battery_kwh"] else ""},
    )  # fmt: skip


INK = "#13201a"
OBSTACLES = {"window": "#8fb9c9", "chimney": "#5e3329", "blocked": "#8c979b"}


def roof_plan(c: Context) -> str:
    """Roof from above, north up, with every module. Holds only numbers and face ids."""
    pts = np.concatenate([f.polygon[:, :2] for f in c.building.faces])
    lo, hi = pts.min(0), pts.max(0)
    px = float(max(hi - lo)) / 85  # drawing unit: about one hundredth of the picture
    edge = px * 7.5
    w, h = (hi - lo) + 2 * edge

    def path(ring: np.ndarray) -> str:
        return " ".join(f"{x - lo[0] + edge:.2f},{hi[1] - y + edge:.2f}" for x, y in ring[:, :2])

    faces = {f.id: f for f in c.building.faces}
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.2f} {h:.2f}" width="{w * 40:.0f}" height="{h * 40:.0f}">']
    out += [
        f'<polygon points="{path(f.polygon)}" fill="{"#c3c8c3" if f.is_flat else "#a9604a"}" stroke="#ffffff" stroke-width="{px * 0.5:.3f}"/>'
        for f in c.building.faces
    ]
    for o in c.obstacles:
        if o.face in faces:
            box = np.array([[-1, -1], [1, -1], [1, 1], [-1, 1]]) * [o.w / 2, o.h / 2] + [o.x, o.y]
            out.append(f'<polygon points="{path(faces[o.face].to_xyz(box))}" fill="{OBSTACLES[o.kind]}"/>')
    for m in c.modules:
        ring = layout.corners(faces[m.face], m, c.module_type)
        out.append(f'<polygon points="{path(ring)}" fill="#1d2c4d" stroke="#e4e8e2" stroke-width="{px * 0.3:.3f}"/>')
    for f in c.building.faces:  # the name of each used face stands outside the roof, beside its lowest edge
        if any(m.face == f.id for m in c.modules):
            ring = f.polygon
            low = ring[:2] if f.is_flat else ring[ring[:, 2] < ring[:, 2].min() + 0.05]
            at = low[:, :2].mean(0)
            away = at - ring[:, :2].mean(0)
            at = at + away / max(float(np.hypot(*away)), 0.01) * px * 4
            out.append(
                f'<text x="{at[0] - lo[0] + edge:.2f}" y="{hi[1] - at[1] + edge + px * 1.4:.2f}" font-family="Instrument Sans, sans-serif" '
                f'font-size="{px * 4:.2f}" font-weight="700" text-anchor="middle" fill="{INK}">{f.id}</text>'
            )
    x, y = w - px * 3, px * 1
    out.append(
        f'<path d="M{x:.2f} {y:.2f}l{px * 1.6:.2f} {px * 5:.2f}l{-px * 1.6:.2f} {-px * 1.2:.2f}l{-px * 1.6:.2f} {px * 1.2:.2f}z" fill="{INK}"/>'
    )
    out.append(
        f'<text x="{x:.2f}" y="{y + px * 9:.2f}" font-family="Instrument Sans, sans-serif" font-size="{px * 4:.2f}" text-anchor="middle" fill="{INK}">N</text></svg>'
    )
    return "".join(out)
