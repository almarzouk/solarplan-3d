# Operations

CI builds the images `solarplan-api` and `solarplan-web` after all tests passed and stores them as the artifact `images`. The server never builds.

`solarctl seed` deletes all customers and orders and therefore only runs with `DEMO_MODE=true`. The database refuses to delete accepted quotes; to remove one on
purpose, run `SET LOCAL app.purge = 'on'` in the same transaction first.

1. Create a database and role, copy `deploy/compose.yml` and a filled `.env` (from `deploy/.env.example`, mode 600) into one folder.
2. `gunzip -c images.tar.gz | docker load`
3. `docker compose run --rm api solarctl migrate`, then on a demo system `docker compose run --rm api solarctl seed`
4. `docker compose up -d`, then add `deploy/solarplan.caddy` with the real host name to the shared Caddy and reload it.

Update: load the new images, migrate, `docker compose up -d`. Roll back: tag the previous image as `latest` and start again. Migrations only
add, with one exception: before going back behind revision 0005, run `docker compose run --rm api alembic downgrade 0004` with the newer image.

The worker calculates one design at a time, fetches building models, removes expired data and, in demo mode, rebuilds all demo data every night (`DEMO_RESET_TIME`,
default 05:30 Europe/Berlin). Weather, calculated results and the official buildings survive the reset.

## Official buildings

The worker fetches the map tiles (1 or 2 km) around an address from the state surveys when somebody asks for it and keeps them. After a year the next visitor
triggers a new download: new versions are added, old ones hidden, and saved designs keep theirs. While a survey is out of reach, visitors draw their building;
the worker asks again for the missing tiles every six hours. `BUILDINGS_MAX_TILES` (default 5000, about 1 MB each) limits the disk space; one visitor can ask
for 40 new tiles an hour. To have a town ready before a presentation, queue everything within some kilometres:

```bash
docker compose run --rm api solarctl buildings 52.28 7.44 4
```

`solarctl sources` asks every survey for a map tile and an aerial image and fails if one does not answer as expected; it needs no database. Run it on
the server after a change to the reading code. The workflow "Data sources" does the same from GitHub, whose addresses North Rhine-Westphalia does not
always let in.
The sources are listed in `api/app/services/tiles.py`. Another state needs one more entry there, if its models are CityGML in UTM zone 32.

Health: `GET /api/health`. Memory limits are in the compose file; the worker needs the most (weather years as arrays).
