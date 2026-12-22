import type { T } from './i18n';
import type { Segment, Spread } from './types';

export type OrderStatus = 'requested' | 'review' | 'quoted' | 'accepted' | 'scheduled' | 'commissioned' | 'declined' | 'cancelled';

export interface OrderSummary {
  id: string;
  code: string;
  status: OrderStatus;
  customer: string;
  planner: string | null;
  address: string;
  design_id: string;
  design: string;
  segment: Segment;
  created_at: string;
  updated_at: string;
  total: number | null;
  kwp: number | null;
  starts_on: string | null;
  ends_on: string | null;
  commissioned_on: string | null;
  registration_due: string | null;
  registered_at: string | null;
}
export interface Quote {
  number: number;
  status: 'sent' | 'expired' | 'accepted' | 'declined' | 'replaced';
  created_at: string;
  valid_until: string;
  decided_at: string | null;
  pdf_sha256: string;
  data: {
    number: string;
    note: string;
    design_version: number;
    kwp: number;
    module_count: number;
    module: { name: string };
    inverter: { name: string };
    battery_kwh: number;
    segment: Segment;
    cost: { lines: { key: string; net: number }[]; net: number; vat: number; vat_rate: number; total: number };
    figures: { pv_kwh: Spread; autarky: Spread };
  };
}
export interface Order extends OrderSummary {
  phone: string;
  email: string;
  message: string;
  measured: { matches: boolean; method: 'on_site' | 'drone' | 'plans'; version: number; at: string; note?: string; by?: string } | null;
  roof_confirmed: boolean;
  current_version: number;
  versions: { number: number; created_at: string; note: string }[];
  quotes: Quote[];
  installer: string | null;
  installer_id: string | null;
  site_note: string;
  has_protocol: boolean;
  registration_number: string;
  closed_reason: string;
  closed_at: string | null;
}
export interface JobSummary {
  id: string;
  code: string;
  status: OrderStatus;
  starts_on: string;
  ends_on: string;
  customer: string;
  phone: string;
  address: string;
  kwp: number;
  module_count: number;
  commissioned_on: string | null;
}
export interface Protocol {
  commissioned_on: string;
  strings: { name: string; modules: number; voc: number; isc: number; insulation: number }[];
  inverter_serial: string;
  meter_number: string;
  meter_reading: number;
  remarks: string;
  signed_by: string;
}
export interface Job extends JobSummary {
  site_note: string;
  design_version: number;
  module: { name: string; watt_peak: number };
  inverter: string;
  battery_kwh: number;
  faces: { face: string; tilt: number; modules: number }[];
  setback: { edge_m: number; obstacle_m: number; party_wall_m: number };
  measured: { method: string; note: string; at: string } | null;
  protocol: Protocol | null;
  today: string;
}

export const STATES: OrderStatus[] = ['requested', 'review', 'quoted', 'accepted', 'scheduled', 'commissioned', 'declined', 'cancelled'];
/** Position in the six steps from the request to the running system; -1 once an order is closed. */
export const STAGE: Record<OrderStatus, number> = { requested: 0, review: 1, quoted: 2, accepted: 3, scheduled: 4, commissioned: 5, declined: -1, cancelled: -1 };
export const statusText = (s: OrderStatus, t: T) =>
  ({
    requested: t('Angefragt', 'Requested'),
    review: t('In Prüfung', 'In review'),
    quoted: t('Angebot liegt vor', 'Quote sent'),
    accepted: t('Beauftragt', 'Ordered'),
    scheduled: t('Montage geplant', 'Installation planned'),
    commissioned: t('In Betrieb', 'Running'),
    declined: t('Abgelehnt', 'Declined'),
    cancelled: t('Beendet', 'Closed'),
  })[s];
export const statusTone = (s: OrderStatus) =>
  (({ requested: 'warn', review: 'active', quoted: 'warn', accepted: 'active', scheduled: 'active', commissioned: 'ok', declined: 'neutral', cancelled: 'neutral' }) as const)[s];
export const methodText = (m: string, t: T) => ({ on_site: t('Aufmaß vor Ort', 'measured on site'), drone: t('Drohnenaufnahme', 'drone survey'), plans: t('Baupläne', 'building plans') })[m] ?? m;
export const daysUntil = (iso: string) => Math.round((Date.parse(iso) - Date.parse(new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }))) / 86_400_000);
