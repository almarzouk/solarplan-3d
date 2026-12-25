# SolarPlan 3D

Website of a fictional German solar installer. Visitors model their building in 3D, place modules on the roof and get a
quarter-hour simulation of yield, self-consumption, cost and payback, always as an average with a range.

**Live demo:** https://solarplan.152-239-127-121.sslip.io (one-click demo logins, data reset every night)

Company, products, prices and people are invented. The calculations are real and checked in CI.

## What it does

- **3D designer:** footprint with free corners, gable, hip, mono-pitch and flat roofs, trees, neighbours, chimneys, roof windows.
  Fill a whole roof area or a drawn one, to the maximum, to a number or to a yearly goal; drag, turn and delete single modules; undo and redo.
  Flat roofs with rows facing south or east-west. A time slider moves the sun and the shadows.
- **Real houses:** address search, then a click on the official LoD2 model with its neighbours and aerial image. Works in all of North Rhine-Westphalia,
  Lower Saxony and Baden-Württemberg: the map tiles around an address are fetched from the open data of the state surveys when somebody asks for them.
  A link opens the planner at a building: `/planer#adresse=Musterweg 7, 53115 Bonn`, for a company `/planer?gebaeude=halle#adresse=…`,
  which also finds the hall behind a small office: the survey says which buildings are for work.
- **Businesses up to 100 kWp:** opening hours or an uploaded quarter-hour meter file (CSV).
- **Three views of one design:** 3D, from above, and a plain list that works with keyboard and screen reader.
- **Simulation:** ten weather years from PVGIS, near shading for every module, battery, heat pump, electric car, legal feed-in limits, 20-year finances.
- **Honest results:** average and range, every assumption listed, engine, tariff and price-list versions stored with each result.
- **From quote to commissioning:** request, planner review in the same designer, PDF quote, binding acceptance, roof measurement, installation date,
  phone view for the installer, commissioning protocol and the reminder for the Marktstammdatenregister (one month).
- **Roles:** customer, planner, installer and administration. All rules live in the backend; the browser only sends positions. Installers see their own appointments and never a price.

## Accuracy gates

These tests fail the build, and with it the deployment. The limits are never loosened to make a build pass.

| Gate | Limit | Test |
|---|---|---|
| Yearly yield against PVGIS 5.3, ten sites, three weather years each | 3 % | `engine/tests/test_gate_pvgis.py` |
| Energy balance of load, battery and grid | 0.1 % | `engine/tests/test_gate_energy_finance.py` |
| Roof area, pitch and azimuth | 1 %, 1° | `engine/tests/test_gate_geometry.py` |
| Sun position and shadows against cases worked out by hand | per case | `engine/tests/test_gate_sun_shadow.py` |
| Finances against an independent calculation | 1 € per year | `engine/tests/test_gate_energy_finance.py` |

## Structure

| Folder | Content |
|---|---|
| `engine/` | Pure Python package: geometry, layout, shading, irradiance, PV, loads, battery, finance. No database, no network. |
| `api/` | FastAPI, SQLAlchemy, Alembic, PostgreSQL. A table is the job queue; no broker. |
| `frontend/` | Next.js, TypeScript, React Three Fiber, Zustand. German and English. |
| `docs/` | [Architecture](docs/architecture.md), [calculation method](docs/calculation.md), [data sources and licences](docs/data-sources.md), [operations](docs/operations.md) |
| `deploy/` | Compose file and Caddy site |

## Run it locally

Needs Python 3.12 with [uv](https://docs.astral.sh/uv/), Node.js 24 and PostgreSQL 16. Copy `api/.env.example` to `api/.env` and
`frontend/.env.example` to `frontend/.env.local` and fill them in.

```bash
cd api && uv sync && uv run solarctl migrate && uv run solarctl seed   # the first seed calculates every demo design
uv run uvicorn app.main:app --port 8880                                 # terminal 1
uv run solarctl worker                                                  # terminal 2
cd frontend && npm ci && npm run build && npm start                     # terminal 3, http://localhost:3880
```

Tests: `uv run pytest` in `engine/` and `api/`, `npm run test:e2e` in `frontend/`.

## Licence

Code: [MIT](LICENSE). Data and services keep their own terms, see [data sources](docs/data-sources.md).
