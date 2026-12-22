"""Catalogue, prices, tariffs and setbacks. Company, products and prices are fictional; legal figures name their source."""

from datetime import date
from typing import Any

EEG27 = "https://dserver.bundestag.de/brd/2026/0735-26.pdf"
BNETZA = "https://www.bundesnetzagentur.de/DE/Fachthemen/ElektrizitaetundGas/ErneuerbareEnergien/EEG_Foerderung/start.html"

MODULES: list[tuple[str, str, dict[str, Any]]] = [
    ("SP-450", "Mertenhof Glas-Glas 450 Wp", {"width": 1.134, "height": 1.762, "watt_peak": 450}),
    ("SP-440B", "Mertenhof Full Black 440 Wp", {"width": 1.134, "height": 1.722, "watt_peak": 440}),
    ("SP-400S", "Mertenhof Kompakt 400 Wp", {"width": 1.045, "height": 1.722, "watt_peak": 400}),
]
INVERTER_KW = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100]

PRICES: dict[str, Any] = {
    "base_eur": 2400,
    "pv_tiers": [{"to_kwp": 10, "eur_per_kwp": 1260}, {"to_kwp": 30, "eur_per_kwp": 1080}, {"to_kwp": 100, "eur_per_kwp": 880}],
    "flat_mount_per_kwp": 60,
    "battery_base": 1000,
    "battery_per_kwh": 400,
    "inverter_replacement_base": 400,
    "inverter_replacement_per_kw": 110,
}

# Solar market value 2025 (annual): 4.508 ct/kWh, published by the transmission system operators.
MARKET = 4.508


def _eeg27(ct: float, reference: float) -> dict[str, Any]:
    """Segments of the adopted EEG 2027 (BR-Drs. 735/26). Service costs, marketing deduction and the share of
    negative-price hours are not in the law; they are assumptions and shown as such."""
    direct = {
        "kind": "direct", "reference_ct": reference, "market_value_ct": MARKET, "service_ct": 0.5, "service_eur_per_year": 300,
        "negative_price_share": 0.15, "cap": 0.5, "cap_permanent": True,
    }  # fmt: skip
    return {
        "years": 20,
        "segments": [
            {"below_kw": 20, "kind": "fixed", "ct": ct, "cap": 0.5, "cap_permanent": False},
            {
                "below_kw": 50,
                "kind": "market_value",
                "market_value_ct": MARKET,
                "max_ct": 10,
                "deduction_ct": 0.7,
                "cap": 0.5,
                "cap_permanent": True,
            },
            {"below_kw": 100, **direct},
            {"below_kw": 1000, **direct, "cap": None},
        ],
    }


_PENDING = (
    "Vom Bundestag am 10.12.2026 beschlossen, am 18.12.2026 im Bundesrat. Zahlungen setzen die beihilferechtliche Genehmigung der "
    "EU-Kommission voraus (§ 104). "
)
_STEP = "Anzulegender Wert 8,00 ct, ab 01.08.2027 alle sechs Monate minus 1 % (§ 49), abzüglich 1 ct (§ 53 Abs. 2). "

TARIFFS: list[dict[str, Any]] = [
    {
        "code": "EEG2023-2026H2", "name": "EEG 2023, Inbetriebnahme August bis Dezember 2026", "valid_from": date(2026, 8, 1), "valid_to": date(2026, 12, 31),
        "status": "in_force", "source_url": BNETZA, "note": "Teileinspeisung nach Bundesnetzagentur. Einspeisung bis zum Einbau von Smart Meter und Steuerbox auf 60 % begrenzt.",
        "rules": {"years": 20, "cap": 0.6, "tiers": [{"to_kw": 10, "ct": 7.70}, {"to_kw": 40, "ct": 6.66}, {"to_kw": 100, "ct": 5.44}]},
    },
    {
        "code": "EEG2027-2027H1", "name": "EEG 2027, Inbetriebnahme Januar bis Juli 2027", "valid_from": date(2027, 1, 1), "valid_to": date(2027, 7, 31),
        "status": "pending_approval", "source_url": EEG27, "note": _PENDING + "Unter 20 kW 7,0 ct (§§ 48, 53).", "rules": _eeg27(7.00, 6.20),
    },
    {
        "code": "EEG2027-2027H2", "name": "EEG 2027, Inbetriebnahme August 2027 bis Januar 2028", "valid_from": date(2027, 8, 1), "valid_to": date(2028, 1, 31),
        "status": "pending_approval", "source_url": EEG27, "note": _PENDING + _STEP + "Amtliche Tabelle noch nicht veröffentlicht.", "rules": _eeg27(6.92, 6.14),
    },
    {
        "code": "EEG2027-2028H1", "name": "EEG 2027, Inbetriebnahme Februar bis Juli 2028", "valid_from": date(2028, 2, 1), "valid_to": date(2028, 7, 31),
        "status": "pending_approval", "source_url": EEG27, "note": _PENDING + _STEP + "Amtliche Tabelle noch nicht veröffentlicht.", "rules": _eeg27(6.84, 6.08),
    },
    {
        "code": "EEG2027-2028H2", "name": "EEG 2027, Inbetriebnahme August bis Dezember 2028", "valid_from": date(2028, 8, 1), "valid_to": date(2028, 12, 31),
        "status": "pending_approval", "source_url": EEG27, "note": _PENDING + _STEP + "Amtliche Tabelle noch nicht veröffentlicht.", "rules": _eeg27(6.76, 6.02),
    },
]  # fmt: skip

_NOTE = "Vorsichtiger Standardwert zur Brandwand, nicht am Text der Landesbauordnung bestätigt. Vor dem Angebot prüfen."
STATES = {
    "BW": "Baden-Württemberg", "BY": "Bayern", "BE": "Berlin", "BB": "Brandenburg", "HB": "Bremen", "HH": "Hamburg", "HE": "Hessen",
    "MV": "Mecklenburg-Vorpommern", "NI": "Niedersachsen", "NW": "Nordrhein-Westfalen", "RP": "Rheinland-Pfalz", "SL": "Saarland",
    "SN": "Sachsen", "ST": "Sachsen-Anhalt", "SH": "Schleswig-Holstein", "TH": "Thüringen",
}  # fmt: skip
SETBACKS = [
    {"state": k, "name": v, "edge_m": 0.3, "obstacle_m": 0.2, "party_wall_m": 1.25, "source": _NOTE, "confirmed": False}
    for k, v in STATES.items()
]
