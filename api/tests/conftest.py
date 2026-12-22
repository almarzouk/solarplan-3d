import os
from pathlib import Path

import pytest

# Settings are read once, so the test database is chosen before the app is imported.
env = Path(__file__).parents[1] / ".env"
if "TEST_DATABASE_URL" not in os.environ and env.exists():
    for line in env.read_text().splitlines():
        if line.startswith("TEST_DATABASE_URL="):
            os.environ["TEST_DATABASE_URL"] = line.split("=", 1)[1]
os.environ.update(
    DATABASE_URL=os.environ["TEST_DATABASE_URL"],
    APP_ENV="test",
    DEMO_MODE="true",
    JOBS_INLINE="true",
    WEATHER_SOURCE="fixture",
    WEATHER_FIXTURE_DIR=str(Path(__file__).parents[2] / "engine/tests/fixtures/pvgis"),
    BUILDINGS_SOURCE="fixture",
    BUILDINGS_FIXTURE_DIR=str(Path(__file__).parent / "fixtures/lod2"),
    SEED_PRIVATE_PASSWORD="test-private-password",
    PUBLIC_ORIGIN="http://testserver",
    LOGIN_RATE_PER_MINUTE="10000",
    SIMULATIONS_PER_HOUR="10000",
)

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.core.db import session_scope  # noqa: E402
from app.core.ratelimit import limiter  # noqa: E402
from app.main import app  # noqa: E402

PASSWORD = "test-private-password"


@pytest.fixture(scope="session", autouse=True)
def database():
    from alembic import command
    from alembic.config import Config

    from app.seed import seeder

    with session_scope() as db:
        db.execute(text("DROP SCHEMA public CASCADE"))
        db.execute(text("CREATE SCHEMA public"))
    root = Path(__file__).parents[1]
    cfg = Config(str(root / "alembic.ini"))
    cfg.set_main_option("script_location", str(root / "migrations"))
    command.upgrade(cfg, "head")
    with session_scope() as db:
        seeder.add_reference(db)
        seeder.add_people(db)


@pytest.fixture(autouse=True)
def fresh_limits():
    limiter.reset()


@pytest.fixture
def client():
    return TestClient(app)


def signed_in(slug: str) -> TestClient:
    c = TestClient(app)
    r = c.post("/api/v1/auth/login", json={"email": f"{slug}@mertenhof-solar.example", "password": PASSWORD})
    assert r.status_code == 200, r.text
    return c


def demo(role: str) -> TestClient:
    c = TestClient(app)
    assert c.post("/api/v1/auth/demo-login", json={"role": role}).status_code == 200
    return c


def payload(**kw):
    base = {
        "segment": "home",
        "location": {"lat": 50.73, "lon": 7.1, "label": "Musterweg 1, Bonn", "state": "NW"},
        "building": {
            "source": "manual",
            "footprint": [[-5.5, -4.5], [5.5, -4.5], [5.5, 4.5], [-5.5, 4.5]],
            "roof": "gable",
            "eave_height": 5.5,
            "pitch": 38,
            "azimuth": 180,
        },
        "modules": [],
        "demand": {"kind": "household", "annual_kwh": 4500},
        "battery_kwh": 10,
    }
    return base | kw


def filled(client: TestClient, n: int | None = 12, area: dict | None = None, **kw) -> dict:
    p = payload(**kw)
    face = client.post("/api/v1/designer/geometry", json={"building": p["building"]}).json()["faces"][0]["id"]
    a = {"id": "A1", "face": face} | (area or {})
    r = client.post("/api/v1/designer/fill", json={"design": p, "area": a, "max_modules": n})
    assert r.status_code == 200, r.text
    return p | {"modules": r.json()["modules"], "areas": [a]}


def simulated(client: TestClient, p: dict) -> dict:
    r = client.post("/api/v1/simulations", json=p)
    assert r.status_code == 202, r.text
    got = client.get(f"/api/v1/simulations/{r.json()['id']}").json()
    assert got["status"] == "done", got["error"]
    return got
