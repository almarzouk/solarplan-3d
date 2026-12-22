"""The design as the browser sends it: positions and choices only. Yields and prices are never accepted."""

import math
from datetime import date
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Discriminator, Field, StringConstraints, Tag, model_validator

MAX_MODULES = 400
MAX_KWP = 100.0

Coord = Annotated[float, Field(ge=-250, le=250, allow_inf_nan=False)]
Metres = Annotated[float, Field(gt=0, le=200, allow_inf_nan=False)]
Angle = Annotated[float, Field(ge=-360, le=360, allow_inf_nan=False)]
Point = tuple[Coord, Coord]
Code = Annotated[str, Field(min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_.\-]+$")]

# Text people type. No control characters and no invisible marks that reverse the reading direction; only `Text` may have line breaks.
_BAD = r"\x{2028}\x{2029}\x{202a}-\x{202e}\x{2066}-\x{2069}\x{7f}-\x{9f}"
Line = Annotated[str, StringConstraints(strip_whitespace=True, pattern=rf"^[^\x00-\x1f{_BAD}]*$")]
Text = Annotated[str, StringConstraints(strip_whitespace=True, pattern=rf"^[^\x00-\x08\x0b\x0c\x0e-\x1f{_BAD}]*$")]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Location(Strict):
    lat: float = Field(ge=47.2, le=55.1)
    lon: float = Field(ge=5.8, le=15.1)
    label: Line = Field(default="", max_length=200)
    state: str = Field(default="", pattern=r"^([A-Z]{2})?$")


class ManualBuilding(Strict):
    source: Literal["manual"] = "manual"
    footprint: list[Point] = Field(min_length=3, max_length=16)
    roof: Literal["gable", "hip", "mono", "flat"]
    eave_height: float = Field(ge=2, le=40)
    pitch: float = Field(default=0, ge=0, le=75)
    azimuth: float = Field(default=180, ge=0, le=360)
    party_edges: list[Annotated[int, Field(ge=0, le=15)]] = Field(default=[], max_length=16)


class OfficialBuildingIn(Strict):
    """A measured building; the visitor may correct its height and the steepness of the roof."""

    source: Literal["official"]
    id: str = Field(pattern=r"^[0-9a-f]{20}$")
    height_offset: float = Field(default=0, ge=-3, le=3)
    pitch_factor: float = Field(default=1, ge=0.7, le=1.3)


def _source(v: Any) -> str:
    return (v.get("source") if isinstance(v, dict) else getattr(v, "source", None)) or "manual"


BuildingIn = Annotated[Annotated[ManualBuilding, Tag("manual")] | Annotated[OfficialBuildingIn, Tag("official")], Discriminator(_source)]


class RoofObstacleIn(Strict):
    id: Code
    face: Code
    kind: Literal["chimney", "window", "blocked"]
    x: Coord
    y: Coord
    w: float = Field(gt=0.05, le=50)
    h: float = Field(gt=0.05, le=50)
    height: float = Field(default=0, ge=0, le=10)


class TreeIn(Strict):
    id: Code
    x: Coord
    y: Coord
    height: float = Field(ge=1, le=45)
    radius: float = Field(ge=0.3, le=15)

    @model_validator(mode="after")
    def _crown(self) -> "TreeIn":
        self.radius = min(self.radius, self.height / 2)
        return self


class BoxIn(Strict):
    id: Code
    x: Coord
    y: Coord
    w: Metres
    d: Metres
    height: float = Field(ge=1, le=120)
    rot: Angle = 0


class AreaIn(Strict):
    """What the visitor selected; kept so the design can be edited later. Module positions decide the result."""

    id: Code
    face: Code
    polygon: list[Point] | None = Field(default=None, min_length=3, max_length=24)
    mode: Literal["flush", "south", "eastwest"] = "flush"
    orientation: Literal["auto", "portrait", "landscape"] = "auto"
    tilt: float = Field(default=13, ge=5, le=35)
    row_gap: float | None = Field(default=None, ge=0, le=5)
    align: Literal["building", "compass"] = "building"


class ModuleIn(Strict):
    id: Code
    face: Code
    x: Coord
    y: Coord
    rot: Angle = 0
    portrait: bool = True
    tilt: float = Field(default=0, ge=0, le=35)
    area: Code | None = None


class HoursIn(Strict):
    weekdays: list[Annotated[int, Field(ge=0, le=6)]] = Field(default=[0, 1, 2, 3, 4], max_length=7)
    start: float = Field(default=7, ge=0, le=23)
    end: float = Field(default=17, ge=1, le=24)
    base_share: float = Field(default=0.25, ge=0, le=1)

    @model_validator(mode="after")
    def _order(self) -> "HoursIn":
        if self.end <= self.start:
            raise ValueError("end must be after start")
        return self


class HeatPumpIn(Strict):
    heat_kwh: float = Field(ge=1000, le=300_000)
    seasonal_cop: float = Field(default=3.4, ge=2, le=6)


class CarIn(Strict):
    km_per_year: float = Field(ge=500, le=200_000)
    kwh_per_100km: float = Field(default=19, ge=10, le=40)
    solar_led: bool = True
    home_by_day: bool = False


class DemandIn(Strict):
    kind: Literal["household", "business", "meter"] = "household"
    annual_kwh: float = Field(default=4000, ge=500, le=2_000_000)
    hours: HoursIn = HoursIn()
    meter_id: UUID | None = None
    heat_pump: HeatPumpIn | None = None
    car: CarIn | None = None

    @model_validator(mode="after")
    def _meter(self) -> "DemandIn":
        if (self.kind == "meter") != (self.meter_id is not None):
            raise ValueError("meter_id belongs to demand kind 'meter'")
        return self


class DesignPayload(Strict):
    segment: Literal["home", "business"]
    location: Location
    building: BuildingIn
    roof_obstacles: list[RoofObstacleIn] = Field(default=[], max_length=40)
    trees: list[TreeIn] = Field(default=[], max_length=20)
    boxes: list[BoxIn] = Field(default=[], max_length=20)
    module_type: Code = "SP-450"
    areas: list[AreaIn] = Field(default=[], max_length=40)
    modules: list[ModuleIn] = Field(max_length=MAX_MODULES)
    demand: DemandIn = DemandIn()
    battery_kwh: float = Field(default=0, ge=0, le=200)
    price_ct: float = Field(default=33, ge=5, le=100)
    price_increase: float = Field(default=0, ge=0, le=0.08)
    commissioning: date = date(2027, 3, 1)
    controllable: bool = False  # smart meter and control box installed and tested

    @model_validator(mode="after")
    def _unique(self) -> "DesignPayload":
        for name in ("modules", "roof_obstacles", "areas"):
            ids = [i.id for i in getattr(self, name)]
            if len(ids) != len(set(ids)):
                raise ValueError(f"duplicate id in {name}")
        return self


class GeometryIn(Strict):
    building: BuildingIn


class FillIn(Strict):
    design: DesignPayload
    area: AreaIn
    max_modules: int | None = Field(default=None, ge=0, le=MAX_MODULES)
    target_kwh: float | None = Field(default=None, gt=0, le=2_000_000)


class RequestIn(Strict):
    """Quote request for a saved design."""

    design_id: UUID
    phone: str = Field(min_length=5, max_length=40, pattern=r"^[0-9 +()/\-]+$")
    street: Line = Field(min_length=3, max_length=120)
    postcode: str = Field(pattern=r"^[0-9]{5}$")
    town: Line = Field(min_length=2, max_length=80)
    message: Text = Field(default="", max_length=1000)
    consent: Literal[True]


class MeasureIn(Strict):
    matches: bool
    method: Literal["on_site", "drone", "plans"]
    note: Text = Field(default="", max_length=500)


class QuoteIn(Strict):
    note: Text = Field(default="", max_length=600)


class AcceptIn(Strict):
    pdf_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    confirm: Literal[True]


class ReasonIn(Strict):
    reason: Text = Field(default="", max_length=500)


class ScheduleIn(Strict):
    installer_id: UUID
    starts_on: date
    days: int = Field(default=2, ge=1, le=14)
    site_note: Text = Field(default="", max_length=600)


class StringIn(Strict):
    name: Line = Field(min_length=1, max_length=20)
    modules: int = Field(ge=1, le=MAX_MODULES)
    voc: float = Field(ge=10, le=1500)
    isc: float = Field(ge=0.05, le=60)
    insulation: float = Field(ge=1, le=100_000)  # megaohm; below 1 the system must not go into operation
    polarity_ok: Literal[True]


class ProtocolIn(Strict):
    commissioned_on: date
    strings: list[StringIn] = Field(min_length=1, max_length=24)
    connectors: Literal[True]
    earthing: Literal[True]
    rcd: Literal[True]
    labels: Literal[True]
    grid_code: Literal[True]
    instructed: Literal[True]
    inverter_serial: Line = Field(min_length=3, max_length=40)
    meter_number: Line = Field(min_length=3, max_length=40)
    meter_reading: float = Field(ge=0, le=10_000_000)
    remarks: Text = Field(default="", max_length=1000)
    signed_by: Line = Field(min_length=2, max_length=120)


class RegistrationIn(Strict):
    number: str = Field(default="", pattern=r"^(SEE[0-9]{12})?$")


class AddressIn(Strict):
    query: Line = Field(min_length=4, max_length=120)


class PlaceIn(Strict):
    lat: float = Field(ge=47.2, le=55.1)
    lon: float = Field(ge=5.8, le=15.1)


def rounded(v: float, digits: int = 4) -> float:
    return round(v, digits) + 0.0 if math.isfinite(v) else 0.0
