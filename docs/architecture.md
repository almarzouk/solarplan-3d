# Architecture

```
Browser ── Caddy ─┬─ /api/*  → api (FastAPI) ──┐
                  └─ /*      → web (Next.js)   ├─ PostgreSQL ── worker (same image as api)
                                               ┘                   └─ PVGIS (once per place)
```

- **The table `simulations` is the queue.** The worker takes rows with `FOR UPDATE SKIP LOCKED`; a job that a crashed worker left behind is
  picked up again. No broker to run, and queue and result are always in the same transaction.
- **The engine knows nothing about the web.** It is a separate package with its own tests, so the accuracy gates run without a database.
- **Results are cached by content.** The key is a hash of the input, engine version, tariff, price list and module data. Equal designs are
  never calculated twice, and a change of any of these can never return an old figure.
- **Every result is self-contained.** It stores its input, the engine, tariff and price-list versions and all assumptions.

- **Official buildings never change.** The id of a building is a hash of its content. New data adds rows; designs keep the building they were
  made with. A design cannot pair a building with the weather of another place.

## Rules live in the backend

- The browser sends module positions. Unknown fields, such as a yield or a price, are refused.
- Geometry is rebuilt and validated before every calculation; limits: 400 modules, 100 kWp.
- Customers get 404 for designs of others, so ids reveal nothing. Installers see neither designs nor prices. There is no super admin.
- Sessions are opaque random tokens; the database holds only their hash. Cookies are HttpOnly, Secure and SameSite=Lax, and every changing
  request must come from the site's own origin.
- Demo accounts are read-only, enforced in one place for all routes. Planning and calculating stay possible because they save nothing.
- Rate limits for sign-in, geometry and simulations; calculations without an account are deleted after 24 hours.

## Frontend

One Zustand store holds the design payload, exactly as the API expects it, and snapshots for undo. The 3D scene, the view from above and the list
all read and write that store. Geometry shown on screen comes from the API, so the picture and the calculation cannot drift apart. The canvas only
renders when something changes.

## Known limits

The rate limiter counts in memory, which is right for one API process only. Partial shading is simplified (see [calculation](calculation.md)).
