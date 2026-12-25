export type Vec3 = [number, number, number];
export type Vec2 = [number, number];
export type RoofType = 'gable' | 'hip' | 'mono' | 'flat';
export type Segment = 'home' | 'business';
export type Role = 'customer' | 'planner' | 'installer' | 'admin';

export interface User {
  id: string;
  email: string;
  name: string;
  phone: string;
  role: Role;
  is_demo: boolean;
}

export interface ManualBuilding {
  source: 'manual';
  footprint: Vec2[];
  roof: RoofType;
  eave_height: number;
  pitch: number;
  azimuth: number;
  party_edges: number[];
}

export interface OfficialBuilding {
  source: 'official';
  id: string;
  height_offset: number;
  pitch_factor: number;
}
export type BuildingIn = ManualBuilding | OfficialBuilding;
/** What a building is for, as the survey says. `other`: carports, silos and the like. */
export type Use = 'home' | 'work' | 'public' | 'other';
export interface NearbyBuilding {
  id: string;
  footprint: Vec2[];
  roofs: Vec2[][];
  height: number;
  distance: number;
  /** The nearest building, the first of the list, and what belongs to it wall to wall. */
  attached: boolean;
  use: Use | null;
  lat: number;
  lon: number;
  state: string;
}
/** Official aerial image; `rotation` turns it (counter-clockwise, degrees) from grid north to true north. */
export interface Aerial {
  url: string;
  size: number;
  rotation: number;
  attribution: string;
}

export interface RoofObstacle {
  id: string;
  face: string;
  kind: 'chimney' | 'window' | 'blocked';
  x: number;
  y: number;
  w: number;
  h: number;
  height: number;
}
export interface Tree {
  id: string;
  x: number;
  y: number;
  height: number;
  radius: number;
}
export interface Box {
  id: string;
  x: number;
  y: number;
  w: number;
  d: number;
  height: number;
  rot: number;
}
export interface Area {
  id: string;
  face: string;
  polygon: Vec2[] | null;
  mode: 'flush' | 'south' | 'eastwest';
  orientation: 'auto' | 'portrait' | 'landscape';
  tilt: number;
  row_gap: number | null;
  align: 'building' | 'compass';
}
export interface Module {
  id: string;
  face: string;
  x: number;
  y: number;
  rot: number;
  portrait: boolean;
  tilt: number;
  area: string | null;
}
export interface HeatPump {
  heat_kwh: number;
  seasonal_cop: number;
}
export interface Car {
  km_per_year: number;
  kwh_per_100km: number;
  solar_led: boolean;
  home_by_day: boolean;
}
export interface Demand {
  kind: 'household' | 'business' | 'meter';
  annual_kwh: number;
  hours: { weekdays: number[]; start: number; end: number; base_share: number };
  meter_id: string | null;
  heat_pump: HeatPump | null;
  car: Car | null;
}
export interface Design {
  segment: Segment;
  location: { lat: number; lon: number; label: string; state: string };
  building: BuildingIn;
  roof_obstacles: RoofObstacle[];
  trees: Tree[];
  boxes: Box[];
  module_type: string;
  areas: Area[];
  modules: Module[];
  demand: Demand;
  battery_kwh: number;
  price_ct: number;
  price_increase: number;
  commissioning: string;
  controllable: boolean;
}

export interface Face {
  id: string;
  polygon: Vec3[];
  outline: Vec2[];
  origin: Vec3;
  u: Vec3;
  v: Vec3;
  n: Vec3;
  pitch: number;
  azimuth: number;
  area: number;
  flat: boolean;
  usable?: Vec2[][];
  usable_area?: number;
}
export interface Neighbour {
  roofs: Vec3[][];
  walls: Vec3[][];
  use: Use | null;
}
export interface BuildingGeometry {
  faces: Face[];
  walls: Vec3[][];
  footprint: Vec2[];
  height: number;
  neighbours: Neighbour[];
  aerial?: Aerial | null;
  use?: Use | null;
}
export interface Violation {
  id: string;
  code: 'outside' | 'overlap' | 'obstacle' | 'tilt_on_pitched' | 'unknown_face';
}
export interface CostLine {
  key: string;
  net: number;
  qty?: number;
  unit?: string;
}
export interface Cost {
  lines: CostLine[];
  net: number;
  vat_rate: number;
  vat_basis: 'zero_rate' | 'net_business' | 'standard_above_30';
  vat: number;
  total: number;
  price_list: string;
}
export interface Check {
  building: BuildingGeometry;
  violations: Violation[];
  kwp: number;
  cost: Cost | null;
  inverter: string | null;
}
export interface CatalogItem {
  code: string;
  kind: 'module' | 'inverter' | 'battery';
  name: string;
  width?: number;
  height?: number;
  watt_peak?: number;
  capacity_kwh?: number;
}
export interface Config {
  demo_mode: boolean;
  max_modules: number;
  max_kwp: number;
  catalog: CatalogItem[];
  states: { code: string; name: string; edge_m: number; obstacle_m: number; party_wall_m: number; confirmed: boolean }[];
  tariffs: { code: string; name: string; valid_from: string; valid_to: string; status: string; source_url: string; note: string }[];
}

export interface Spread {
  mean: number;
  low: number;
  high: number;
}
export type DayShape = Record<'pv' | 'load' | 'charge' | 'discharge' | 'import' | 'export', number[]>;
export interface FinanceRow {
  year: number;
  self_used_kwh: number;
  exported_kwh: number;
  savings: number;
  feed_in: number;
  costs: number;
  net: number;
  cumulative: number;
}
export interface Finance {
  payback_years: number | null;
  irr: number | null;
  total_gain: number;
  cost_per_kwh_ct: number | null;
  rows: FinanceRow[];
}
export interface Result {
  engine_version: string;
  kwp: number;
  module_count: number;
  weather_years: number[];
  scenarios: number;
  pv_kwh: Spread;
  specific_yield: number;
  shading_loss: number;
  clipped_kwh: number;
  load_kwh: Spread;
  heat_pump_kwh: number;
  car_kwh: number;
  self_used_kwh: Spread;
  self_consumption: Spread;
  autarky: Spread;
  import_kwh: Spread;
  export_kwh: Spread;
  curtailed_kwh: Spread;
  battery: { charged_kwh: number; discharged_kwh: number; loss_kwh: number; cycles: number };
  balance_error: number;
  monthly: Record<'pv' | 'load' | 'import' | 'export' | 'self_used', number[]>;
  typical_days: Record<'summer' | 'transition' | 'winter', DayShape>;
  first_year_benefit: Spread;
  payback_years: { mean: number | null; low: number | null; high: number | null };
  modules: Record<string, number>;
  module_shading: Record<string, number>;
  inverter: { code: string; name: string; ac_kw: number };
  tariff: {
    code: string;
    name: string;
    status: 'in_force' | 'pending_approval' | 'unverified';
    kind: 'fixed' | 'market_value' | 'direct' | 'none';
    ct_per_kwh: number;
    years: number;
    export_cap: number | null;
    cap_permanent: boolean;
    source_url: string;
    note: string;
    details: Record<string, number>;
  };
  cost: Cost;
  finance: Finance;
  finance_without_tariff: Finance | null;
  assumptions: {
    engine_version: string;
    weather: { source: string; years: [number, number]; lat: number; lon: number; elevation: number };
    load_profiles: 'opsd' | 'opening_hours' | 'upload';
    building?: { source: 'manual' | 'official'; neighbours: number; attribution?: string };
    losses: Record<string, number>;
    inverter_efficiency: number;
    module_degradation: number;
    battery: { round_trip: number; power_kw: number; capacity_after_20_years: number } | null;
    maintenance_rate: number;
    inverter_replacement: { year: number; eur: number };
    price_ct: number;
    price_increase: number;
    commissioning: string;
    setback: { state: string; edge_m: number; obstacle_m: number; party_wall_m: number; confirmed: boolean };
    price_list: string;
    tariff: string;
  };
}
export interface Simulation {
  id: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  ahead: number;
  error: string | null;
  result: Result | null;
  input: Design;
  engine_version: string | null;
  created_at: string;
  expires_at: string | null;
}
export interface DesignSummary {
  id: string;
  name: string;
  segment: Segment;
  address: string;
  version: number;
  created_at: string;
  updated_at: string;
  customer: string;
  kwp: number | null;
  module_count: number | null;
  pv_kwh: number | null;
  autarky: number | null;
  payback_years: number | null;
  total: number | null;
}
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pages: number;
}
