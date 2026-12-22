"""Build the bundled household load profiles from measured data.

Source: Open Power System Data, data package "household_data", version 2020-04-15 (CC BY 4.0),
primary data from the CoSSMic project (Konstanz). https://data.open-power-system-data.org/household_data/2020-04-15/

Heat pump, EV and PV are removed so that only ordinary household use remains. The result is one
non-leap calendar year per household in local time (365 x 96 quarter hours), normalised to a sum of 1.

    python tools/build_household_profiles.py household_data_15min_singleindex.csv
"""

import sys
from pathlib import Path

import numpy as np
import pandas as pd

P = "DE_KN_residential"
WINDOWS = {2: "2016-01-01", 3: "2016-04-01", 4: "2016-01-01", 5: "2017-01-01"}


def quarter_energy(df: pd.DataFrame, name: str) -> pd.Series:
    """Energy per quarter hour from a cumulative meter; interpolated stretches and meter jumps become gaps."""
    e = df[f"{P}{name}"].diff()
    bad = df["interpolated"].fillna("").str.contains(f"residential{name}", regex=False)
    return e.mask(bad | (e < -0.02) | (e > 5)).clip(lower=0)


def household(df: pd.DataFrame, i: int) -> pd.Series:
    load = quarter_energy(df, f"{i}_grid_import")
    for part, sign in (("pv", 1), ("grid_export", -1), ("heat_pump", -1), ("ev", -1)):
        if f"{P}{i}_{part}" in df:
            load = load + sign * quarter_energy(df, f"{i}_{part}")
    return load.mask(load < -0.05).clip(lower=0)


def main() -> None:
    df = pd.read_csv(sys.argv[1], index_col=0, parse_dates=[0], low_memory=False)
    out: dict[str, np.ndarray] = {}
    for i, start in WINDOWS.items():
        s = household(df, i).tz_convert("Europe/Berlin")
        lo = pd.Timestamp(start, tz="Europe/Berlin")
        s = s[(s.index >= lo) & (s.index < lo + pd.DateOffset(years=1))]
        s = s[~((s.index.month == 2) & (s.index.day == 29))]
        coverage = s.notna().mean()
        # Fill gaps with the mean of the same weekday type and quarter hour in the surrounding month.
        q = s.index.hour * 4 + s.index.minute // 15
        s = s.fillna(s.groupby([s.index.month, s.index.day_of_week >= 5, q]).transform("mean"))
        s = s.fillna(s.groupby(q).transform("mean"))
        nonleap = pd.to_datetime({"year": 2023, "month": s.index.month, "day": s.index.day}).dt.day_of_year.to_numpy() - 1
        year = np.zeros(365 * 96)
        n = np.zeros(365 * 96)
        np.add.at(year, nonleap * 96 + q, s.to_numpy())
        np.add.at(n, nonleap * 96 + q, 1)
        year = np.where(n > 0, year / np.maximum(n, 1), np.roll(year, 4))  # spring DST gap: hour before
        first_weekday = lo.day_of_week if start.endswith("01-01") else pd.Timestamp(lo.year + 1, 1, 1).day_of_week
        print(f"household {i}: {year.sum():.0f} kWh, measured {coverage:.1%}, peak {year.max() * 4:.2f} kW, 1 Jan weekday {first_weekday}")
        out[f"h{i}"] = (year / year.sum()).astype("f4")
        out[f"h{i}_weekday"] = np.array(first_weekday)
    np.savez_compressed(Path(__file__).parents[1] / "src/solarengine/data/households.npz", **out)


main()
