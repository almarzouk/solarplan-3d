# Architecture

```
Browser ── Caddy ─┬─ /api/*  → api (FastAPI) ──┐
                  └─ /*      → web (Next.js)   ├─ PostgreSQL ── worker (same image as api)
                                               ┘                   ├─ PVGIS (once per place)
                                                                   └─ state surveys (once per map tile)
```

- **The table `simulations` is the queue.** The worker takes rows with `FOR UPDATE SKIP LOCKED`; a job that a crashed worker left behind is
  picked up again. No broker to run, and queue and result are always in the same transaction.
- **The engine knows nothing about the web.** It is a separate package with its own tests, so the accuracy gates run without a database.
- **Results are cached by content.** The key is a hash of the input, engine version, tariff, price list and module data. Equal designs are
  never calculated twice, and a change of any of these can never return an old figure.
- **Every result is self-contained.** It stores its input, the engine, tariff and price-list versions and all assumptions.

- **Official buildings come on demand.** The three states publish tens of thousands of map tiles, hundreds of gigabytes. The first visitor at a place
  waits a few seconds while the worker fetches the tiles around the address; for everybody after that they are in the database. `building_tiles` is both the list of
  what is there and the queue. The browser only sends a point, so nobody can make the server call another address. If a survey does not answer,
  the visitor draws the building instead of waiting. This runs in a thread of its own, so a slow survey never holds up a calculation.
- **Official buildings never change.** The id of a building is a hash of its content. New data adds rows; designs keep the building they were
  made with. A design cannot pair a building with the weather of another place.

## Rules live in the backend

- The browser sends module positions. Unknown fields, such as a yield or a price, are refused.
- Geometry is rebuilt and validated before every calculation; limits: 400 modules, 100 kWp.
- Customers get 404 for designs of others, so ids reveal nothing. Installers see neither designs nor prices. There is no super admin.
- Sessions are opaque random tokens; the database holds only their hash. Cookies are HttpOnly, Secure and SameSite=Lax, and every changing
  request must come from the site's own origin.
- An order moves through `requested, review, quoted, accepted, scheduled, commissioned`. Every step is one function in
  `api/app/services/projects.py`, used by the routes and by the demo data. Each change locks the order row first.
- **What was accepted stays as it was.** A quote holds its own copy of prices, figures and versions plus the finished PDF. The customer accepts by
  the checksum of the PDF they read. Database triggers refuse changes to quotes, saved design versions, finished calculations and protocols,
  even if the application has a bug.
- **No installation date without a confirmed roof.** The planner confirms the roof shape of a design version. If it changes, the confirmation no
  longer fits and the date is refused. A deviation after acceptance leads to a new quote; the old contract stays valid until the new one is accepted.
- **Installers have their own routes** (`/jobs`) that build the answer field by field from what they may see, instead of hiding fields of a larger one.
- Demo accounts are read-only, enforced in one place for all routes. Planning and calculating stay possible because they save nothing.
- Rate limits for sign-in, geometry and simulations; calculations without an account are deleted after 24 hours.

## Frontend

One Zustand store holds the design payload, exactly as the API expects it, and snapshots for undo. The 3D scene, the view from above and the list
all read and write that store. Geometry shown on screen comes from the API, so the picture and the calculation cannot drift apart. The canvas only
renders when something changes.

A device may take the graphics memory away, as phones do with pages in the background. The scene is then built again on a new canvas as soon as the
visitor is back. A browser without WebGL 2 gets a picture of the house on the landing page, and the view from above and the list in the planner.

One scene (`frontend/src/components/scene`) draws the building for the landing page, the designer and the result. Roof, modules and obstacles are the
geometry from the API; windows, tiles, garden and fields are decoration and never enter a calculation. The sun and the light stand where they are at
the chosen place, day and hour.

The example figures on the landing page are calculated, never written by hand. `frontend/tools/make-example.mjs` lets a running API calculate the house, then
`engine/tools/landing_figures.py` adds one recorded day and the comparison with PVGIS. Run both, in this order, after a change to the engine.

## Documents

PDFs are made with [Typst](https://typst.app) from the templates in `api/app/assets`. Text that people entered is passed as data and printed as it is; it is
never read as markup. The compiler sees only the template folder and needs no network. The roof plan is an SVG drawn from the same geometry as
the calculation.

## Known limits

No e-mail is sent: quotes, dates and the registration reminder appear in the account, the reminder also as a calendar file. 
The rate limiter counts in memory, which is right for one API process only. Partial shading is simplified (see [calculation](calculation.md)).
