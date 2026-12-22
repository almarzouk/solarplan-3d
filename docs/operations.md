# Operations

CI builds the images `solarplan-api` and `solarplan-web` after all tests passed and stores them as the artifact `images`. The server never builds.

`solarctl seed` deletes all customers and orders and therefore only runs with `DEMO_MODE=true`. The database refuses to delete accepted quotes; to remove one on
purpose, run `SET LOCAL app.purge = 'on'` in the same transaction first.

1. Create a database and role, copy `deploy/compose.yml` and a filled `.env` (from `deploy/.env.example`, mode 600) into one folder.
2. `gunzip -c images.tar.gz | docker load`
3. `docker compose run --rm api solarctl migrate`, then on a demo system `docker compose run --rm api solarctl seed`
4. `docker compose up -d`, then add `deploy/solarplan.caddy` with the real host name to the shared Caddy and reload it.

Update: load the new images, migrate, `docker compose up -d`. Roll back: tag the previous image as `latest` and start again; migrations only add.

The worker calculates one design at a time, removes expired data and, in demo mode, rebuilds all demo data every night (`DEMO_RESET_TIME`,
default 05:30 Europe/Berlin). Weather and calculated results survive the reset.

## Official buildings

The extract is made once on any computer with a good connection (about 5 GB of downloads, each tile is deleted after reading) and then loaded:

```bash
solarctl buildings-extract bonn /tmp/tiles bonn.jsonl.gz
```

```bash
solarctl buildings-load bonn bonn.jsonl.gz
```

Regions: `bonn`, `heidelberg` (`api/app/services/lod2.py`). Loading again adds new versions and hides old ones; saved designs keep theirs.

Health: `GET /api/health`. Memory limits are in the compose file; the worker needs the most (weather years as arrays).
