"""Application settings, validated once at start-up."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_env: Literal["development", "test", "production"] = "development"
    database_url: str = Field(..., description="postgresql+psycopg://user:pass@host:port/db")
    public_origin: str = "http://localhost:3880"
    cookie_secure: bool = False
    trust_proxy_headers: bool = False
    log_level: str = "INFO"

    # Demo mode: one read-only account per role, data rebuilt every night.
    demo_mode: bool = False
    demo_reset_time: str = "05:30"  # Europe/Berlin
    seed_designs: int = 64
    seed_private_password: str = ""  # accounts with write access; empty = no password login for them

    # Weather: "pvgis" fetches and caches; "fixture" reads recorded series (tests and CI, no network).
    weather_source: Literal["pvgis", "fixture"] = "pvgis"
    weather_fixture_dir: str = "../engine/tests/fixtures/pvgis"
    weather_first_year: int = 2014
    weather_last_year: int = 2023

    # Address search and aerial images; a contact address is required by the Nominatim policy in production.
    geocoder_url: str = "https://nominatim.openstreetmap.org/search"
    geocoder_user_agent: str = "SolarPlan3D-demo"

    # Building models: "survey" fetches map tiles from the state surveys on demand; "fixture" reads samples (tests and CI, no network).
    buildings_source: Literal["survey", "fixture"] = "survey"
    buildings_fixture_dir: str = "tests/fixtures/lod2"
    buildings_max_tiles: int = 5000  # about 1 MB each

    jobs_inline: bool = False  # do the work of the worker inside the request (tests only)
    simulations_per_hour: int = 40
    login_rate_per_minute: int = 10
    anonymous_ttl_hours: int = 24
    meter_ttl_days: int = 30

    @model_validator(mode="after")
    def _check(self) -> "Settings":
        if self.app_env == "production":
            if not self.cookie_secure:
                raise ValueError("COOKIE_SECURE must be true in production")
            if "CHANGE_ME" in self.database_url:
                raise ValueError("DATABASE_URL still holds the placeholder")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
