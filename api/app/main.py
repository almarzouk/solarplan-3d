import logging

from fastapi import APIRouter, Depends, FastAPI
from solarengine import ENGINE_VERSION
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db
from app.core.deps import check_origin
from app.core.errors import install_error_handlers
from app.modules import admin, auth, designer, designs, jobs, meters, projects, simulations, sites

logging.basicConfig(level=get_settings().log_level, format="%(asctime)s %(levelname)s %(name)s %(message)s")

production = get_settings().app_env == "production"
app = FastAPI(
    title="SolarPlan 3D API",
    version="1.0.0",
    docs_url=None if production else "/api/docs",
    redoc_url=None,
    openapi_url=None if production else "/api/openapi.json",
)
install_error_handlers(app)

api = APIRouter(prefix="/api/v1", dependencies=[Depends(check_origin)])
for module in (auth, designer, sites, meters, simulations, designs, projects, jobs, admin):
    api.include_router(module.router)
app.include_router(api)


@app.get("/api/health")
def health(db: Session = Depends(get_db)) -> dict[str, str]:
    db.execute(text("SELECT 1"))
    return {"status": "ok", "engine": ENGINE_VERSION}
