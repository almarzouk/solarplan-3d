"""Database schema. Geometry and results are JSONB: they are always read and written as a whole."""

import uuid
from datetime import date, datetime
from typing import Any, Literal

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Identity,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    type_annotation_map = {dict[str, Any]: JSONB, datetime: DateTime(timezone=True)}


class WithId:
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)


class Created:
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class User(WithId, Created, Base):
    __tablename__ = "users"
    email: Mapped[str] = mapped_column(String(254), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    phone: Mapped[str] = mapped_column(String(40), default="")
    role: Mapped[str] = mapped_column(String(16))  # customer | planner | installer | admin
    password_hash: Mapped[str | None] = mapped_column(String(200))
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    is_seed: Mapped[bool] = mapped_column(Boolean, default=False)  # made up by the seeder; the only people a demo account may see


class UserSession(WithId, Created, Base):
    __tablename__ = "user_sessions"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime]


class AuditLog(WithId, Created, Base):
    __tablename__ = "audit_logs"
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    action: Mapped[str] = mapped_column(String(60))
    entity: Mapped[str] = mapped_column(String(40))
    entity_id: Mapped[str] = mapped_column(String(60))
    detail: Mapped[dict[str, Any]] = mapped_column(default=dict)


class WeatherDataset(WithId, Base):
    """PVGIS hourly series of one place, compressed. Kept across nightly resets."""

    __tablename__ = "weather_datasets"
    __table_args__ = (UniqueConstraint("lat_key", "lon_key", "source"),)
    lat_key: Mapped[int]  # 1/50 degree
    lon_key: Mapped[int]
    source: Mapped[str] = mapped_column(String(40))
    data: Mapped[bytes] = mapped_column(LargeBinary)
    fetched_at: Mapped[datetime] = mapped_column(server_default=func.now())


class BuildingTile(Base):
    """One map tile of a state survey, fetched when somebody asks for an address in it. The table is also the queue."""

    __tablename__ = "building_tiles"
    id: Mapped[str] = mapped_column(String(11), primary_key=True)  # state and lower left corner in kilometres: NI-385-5820
    status: Mapped[str] = mapped_column(String(10))  # queued, running, done, absent (the survey has no such tile), failed
    requested_at: Mapped[datetime]
    loaded_at: Mapped[datetime | None]


Use = Literal["home", "work", "public", "other"]


class OfficialBuilding(Base):
    """LoD2 model of the state survey. The id is a hash of the shape, so the shape never changes once a design uses it."""

    __tablename__ = "official_buildings"
    __table_args__ = (Index("ix_official_buildings_xy", "x", "y"),)
    id: Mapped[str] = mapped_column(String(20), primary_key=True)
    tile_id: Mapped[str] = mapped_column(ForeignKey("building_tiles.id"), index=True)
    source_id: Mapped[str] = mapped_column(String(60))
    x: Mapped[float] = mapped_column(Float)  # UTM 32N
    y: Mapped[float] = mapped_column(Float)
    ground: Mapped[float] = mapped_column(Float)  # metres above sea level
    height: Mapped[float] = mapped_column(Float)
    data: Mapped[bytes] = mapped_column(LargeBinary)
    function: Mapped[str | None] = mapped_column(String(12))  # what it is for, in the code of the survey: 31001_2143 is a storage hall
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    tile: Mapped[BuildingTile] = relationship()

    @property
    def state(self) -> str:
        return self.tile_id[:2]

    @property
    def use(self) -> Use | None:
        """What the building is for, in four groups. Carports, silos and the like have codes of their own."""
        if self.function is None:
            return None
        uses: dict[str, Use] = {"31001_1": "home", "31001_2": "work", "31001_3": "public"}
        return uses.get(self.function[:7], "other")


class GeocodeCache(Base):
    """Answers of the address search. The query itself is stored only as a hash."""

    __tablename__ = "geocode_cache"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    results: Mapped[dict[str, Any]]
    fetched_at: Mapped[datetime] = mapped_column(server_default=func.now())


class MeterUpload(WithId, Created, Base):
    """Uploaded load profile. Deleted automatically; results keep only totals."""

    __tablename__ = "meter_uploads"
    owner_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    data: Mapped[bytes] = mapped_column(LargeBinary)
    first_weekday: Mapped[int]
    annual_kwh: Mapped[float] = mapped_column(Float)
    info: Mapped[dict[str, Any]]
    expires_at: Mapped[datetime] = mapped_column(index=True)


class CatalogItem(WithId, Base):
    __tablename__ = "catalog_items"
    code: Mapped[str] = mapped_column(String(40), unique=True)
    kind: Mapped[str] = mapped_column(String(16))  # module | inverter | battery
    name: Mapped[str] = mapped_column(String(120))
    data: Mapped[dict[str, Any]]
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    sort: Mapped[int] = mapped_column(Integer, default=0)


class PriceList(WithId, Created, Base):
    __tablename__ = "price_lists"
    code: Mapped[str] = mapped_column(String(40), unique=True)
    valid_from: Mapped[date]
    data: Mapped[dict[str, Any]]


class TariffVersion(WithId, Created, Base):
    """Feed-in rules by commissioning date. A change is a new row; old results keep pointing at theirs."""

    __tablename__ = "tariff_versions"
    code: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    valid_from: Mapped[date]  # commissioning date, inclusive
    valid_to: Mapped[date]
    status: Mapped[str] = mapped_column(String(24))  # in_force | pending_approval | unverified
    rules: Mapped[dict[str, Any]]
    source_url: Mapped[str] = mapped_column(String(300))
    note: Mapped[str] = mapped_column(Text, default="")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class SetbackRule(WithId, Base):
    __tablename__ = "setback_rules"
    state: Mapped[str] = mapped_column(String(2), unique=True)
    name: Mapped[str] = mapped_column(String(60))
    edge_m: Mapped[float] = mapped_column(Float)
    obstacle_m: Mapped[float] = mapped_column(Float)
    party_wall_m: Mapped[float] = mapped_column(Float)
    source: Mapped[str] = mapped_column(Text, default="")
    confirmed: Mapped[bool] = mapped_column(Boolean, default=False)


class Simulation(WithId, Created, Base):
    """A calculation request, its result, and at the same time the job queue (FOR UPDATE SKIP LOCKED)."""

    __tablename__ = "simulations"
    __table_args__ = (Index("ix_simulations_queue", "status", "created_at"), Index("ix_simulations_expiry", "expires_at"))
    status: Mapped[str] = mapped_column(String(12), default="queued")  # queued | running | done | failed
    input: Mapped[dict[str, Any]]
    input_hash: Mapped[str] = mapped_column(String(64))
    result: Mapped[dict[str, Any] | None]
    error: Mapped[str | None] = mapped_column(String(60))
    engine_version: Mapped[str | None] = mapped_column(String(20))
    tariff_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("tariff_versions.id"))
    price_list_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("price_lists.id"))
    owner_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    started_at: Mapped[datetime | None]
    finished_at: Mapped[datetime | None]
    expires_at: Mapped[datetime | None]  # NULL once it belongs to a saved design


class SimulationCache(Base):
    """Results by content: same design, engine, tariff and prices give the same result. Survives the nightly reset."""

    __tablename__ = "simulation_cache"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    result: Mapped[dict[str, Any]]
    used_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Design(WithId, Created, Base):
    __tablename__ = "designs"
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    segment: Mapped[str] = mapped_column(String(12))
    address: Mapped[str] = mapped_column(String(200), default="")
    current_version: Mapped[int] = mapped_column(Integer, default=1)
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())
    owner: Mapped[User] = relationship()
    versions: Mapped[list["DesignVersion"]] = relationship(
        back_populates="design", cascade="all, delete-orphan", order_by="DesignVersion.number"
    )


class DesignVersion(WithId, Created, Base):
    """Never updated after it is written: a change adds a version."""

    __tablename__ = "design_versions"
    __table_args__ = (UniqueConstraint("design_id", "number"),)
    design_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("designs.id", ondelete="CASCADE"))
    number: Mapped[int]
    payload: Mapped[dict[str, Any]]
    simulation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("simulations.id"))
    author_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    note: Mapped[str] = mapped_column(String(500), default="")
    design: Mapped[Design] = relationship(back_populates="versions")
    simulation: Mapped[Simulation] = relationship()


class Project(WithId, Created, Base):
    """One customer order from the request to the registration of the running system.

    requested -> review -> quoted -> accepted -> scheduled -> commissioned; declined and cancelled end it early.
    """

    __tablename__ = "projects"
    __table_args__ = (Index("ix_projects_installer", "installer_id", "starts_on"),)
    seq: Mapped[int] = mapped_column(Integer, Identity(), unique=True)
    status: Mapped[str] = mapped_column(String(16), default="requested", index=True)
    customer_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    design_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("designs.id"), index=True)
    planner_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    phone: Mapped[str] = mapped_column(String(40))
    street: Mapped[str] = mapped_column(String(120))
    postcode: Mapped[str] = mapped_column(String(5))
    town: Mapped[str] = mapped_column(String(80))
    message: Mapped[str] = mapped_column(Text, default="")
    measured: Mapped[dict[str, Any] | None]  # who confirmed which roof, when and how
    installer_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    starts_on: Mapped[date | None] = mapped_column(Date)
    ends_on: Mapped[date | None] = mapped_column(Date)
    site_note: Mapped[str] = mapped_column(Text, default="")  # planner to installer
    protocol: Mapped[dict[str, Any] | None]
    protocol_pdf: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    commissioned_on: Mapped[date | None] = mapped_column(Date)
    registration_due: Mapped[date | None] = mapped_column(Date)
    registered_at: Mapped[datetime | None]
    registration_number: Mapped[str] = mapped_column(String(20), default="")
    closed_reason: Mapped[str] = mapped_column(String(500), default="")
    closed_at: Mapped[datetime | None]
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())
    customer: Mapped[User] = relationship(foreign_keys=[customer_id])
    planner: Mapped[User | None] = relationship(foreign_keys=[planner_id])
    installer: Mapped[User | None] = relationship(foreign_keys=[installer_id])
    design: Mapped[Design] = relationship()
    quotes: Mapped[list["Quote"]] = relationship(back_populates="project", cascade="all, delete-orphan", order_by="Quote.number")

    @property
    def code(self) -> str:
        return f"V-{self.created_at.year}-{self.seq:04d}"


class Quote(WithId, Created, Base):
    """What the customer was offered. A database trigger refuses changes to the content after it was sent."""

    __tablename__ = "quotes"
    __table_args__ = (UniqueConstraint("project_id", "number"),)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    number: Mapped[int]
    status: Mapped[str] = mapped_column(String(12), default="sent")  # sent | accepted | declined | replaced
    design_version_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("design_versions.id"))
    valid_until: Mapped[date] = mapped_column(Date)
    data: Mapped[dict[str, Any]]
    pdf: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    pdf_sha256: Mapped[str] = mapped_column(String(64))
    decided_at: Mapped[datetime | None]
    project: Mapped[Project] = relationship(back_populates="quotes")
    version: Mapped[DesignVersion] = relationship()
