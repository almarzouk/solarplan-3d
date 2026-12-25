# Data sources and licences

| Data | Use | Terms |
|---|---|---|
| [PVGIS 5.3](https://re.jrc.ec.europa.eu/pvg_tools/en/), European Commission, JRC (SARAH-3, ERA5) | Hourly irradiance, temperature and wind; reference for the accuracy gate. Fetched once per grid cell and cached. | © European Union, PVGIS |
| [Open Power System Data, Household Data, 2020-04-15](https://data.open-power-system-data.org/household_data/2020-04-15/) (CoSSMic project, Konstanz) | Four measured households, resampled to 15 minutes and normalised, in `engine/src/solarengine/data/households.npz` | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), adapted by `engine/tools/build_household_profiles.py` |
| EEG 2023 rates, [Bundesnetzagentur](https://www.bundesnetzagentur.de/DE/Fachthemen/ElektrizitaetundGas/ErneuerbareEnergien/EEG_Foerderung/start.html) | Tariffs until 31 December 2026 | Official figures |
| EEG 2027, [Bundesrat printed paper 735/26](https://dserver.bundestag.de/brd/2026/0735-26.pdf) | Tariffs from 1 January 2027, marked as pending until the EU Commission approves them | Official text |
| [LoD2 building models NRW](https://www.opengeodata.nrw.de/produkte/geobasis/3dg/lod2_gml/) and aerial images | Roof shapes, neighbours, what a building is for (living, work, public), ground image | [dl-de/zero-2-0](https://www.govdata.de/dl-de/zero-2-0), Geobasis NRW |
| [LoD2 building models and aerial images Lower Saxony](https://ni-lgln-opengeodata.hub.arcgis.com/) | The same | © GeoBasis-DE/LGLN 2026, Daten geändert, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) ([terms](https://www.lgln.niedersachsen.de/download/59483/Allgemeine_Geschaefts-_und_Nutzungsbedingungen_AGNB_.pdf), no. 7) |
| [LoD2 building models and aerial images Baden-Württemberg](https://opengeodata.lgl-bw.de/) | The same | LGL-BW (2026) [Datenlizenz Deutschland - Namensnennung - Version 2.0](https://www.govdata.de/dl-de/by-2-0), www.lgl-bw.de, adapted |
| [Nominatim](https://operations.osmfoundation.org/policies/nominatim/), OpenStreetMap | Address search: only after a click, from the server, cached, at most one request per second | © OpenStreetMap contributors, ODbL |

The font in the PDFs is [Instrument Sans](https://github.com/Instrument/instrument-sans) under the SIL Open Font License (`api/app/assets/fonts/OFL.txt`).
The website uses [Mona Sans](https://github.com/github/mona-sans), also under the SIL Open Font License, installed as an npm package.

The pictures in `frontend/public/bilder` are rendered from the site's own 3D scene.

Building models are fetched on demand, one map tile at a time, and kept for a year; the source note in the planner and in every result shows the year
of the download. They are not part of this repository. `api/tests/fixtures/lod2` holds a few buildings per state for the tests.

## Deliberately not used

- **BDEW standard load profiles:** the publisher's site reserves its content and gives no licence for the files, so they are not
  included. Households use the measured profiles above, businesses a model built from their opening hours.
- **Google imagery or maps.**

## Figures without an official source

Marked as assumptions in the result as well: prices and products (invented), marketing deduction 0.7 ct/kWh, direct-marketing service
0.5 ct/kWh plus 300 € per year, 15 % of exported energy in hours with negative prices, setbacks of 0.3 m to the edge, 0.2 m to obstacles
and 1.25 m to party walls. The setbacks are cautious defaults that nobody has checked against the 16 state building codes yet.
