import { ApiError } from './api';
import type { T } from './i18n';

const EN: Record<string, string> = {
  bad_credentials: 'E-mail or password is not correct.',
  unauthenticated: 'Please sign in.',
  bad_origin: 'The request came from another site.',
  customers_only: 'Designs are saved by customers in their own account.',
  demo_read_only: 'This demo account cannot save or change anything.',
  forbidden: 'You do not have permission for this.',
  simulation_not_done: 'The calculation has not finished yet.',
  bad_period: 'The end is before the start.',
  bad_tiers: 'The price steps must increase and reach 100 kWp.',
  layout_invalid: 'Some modules break the spacing rules.',
  no_modules: 'Please place at least one module.',
  no_tariff: 'No feed-in rule is on file for this commissioning date.',
  tilt_on_pitched: 'Tilted mounting is for flat roofs only.',
  too_large: 'The calculator is limited to 100 kWp.',
  unknown_module_type: 'This module type is not in the catalogue.',
  rate_limited: 'Too many requests. Please wait a moment.',
  queue_full: 'Many calculations are running right now. Please try again in a few minutes.',
  code_taken: 'This code is already in use.',
  email_taken: 'An account with this e-mail address already exists.',
  last_item: 'At least one item of this kind must stay active.',
  own_account: 'You cannot lock your own account.',
  validation_failed: 'Please check your input.',
  not_found: 'This entry was not found.',
};
Object.assign(EN, {
  invalid_footprint: 'The outline crosses itself or is smaller than 4 m². Please move the corners.',
  invalid_pitch: 'The roof pitch must be between 1 and 75 degrees.',
  hip_needs_rectangle: 'A hipped roof needs a rectangular outline here.',
  invalid_area: 'The drawn area crosses itself.',
  no_roof: 'The building has no usable roof area.',
});
const DE: Record<string, string> = {
  invalid_footprint: 'Der Grundriss schneidet sich selbst oder ist kleiner als 4 m². Bitte die Ecken verschieben.',
  invalid_pitch: 'Die Dachneigung muss zwischen 1 und 75 Grad liegen.',
  hip_needs_rectangle: 'Ein Walmdach braucht hier einen rechteckigen Grundriss.',
  invalid_area: 'Die gezeichnete Fläche schneidet sich selbst.',
  no_roof: 'Das Gebäude hat keine nutzbare Dachfläche.',
};

export function errorText(e: unknown, t: T): string {
  if (e instanceof ApiError) {
    if (e.code === 'offline') return t('Der Server ist nicht erreichbar. Bitte prüfen Sie die Verbindung.', 'The server cannot be reached. Please check your connection.');
    if (e.status < 500 || e.code === 'queue_full')
      return t(DE[e.code] ?? e.message, EN[e.code] ?? 'The building cannot be calculated like this. Please check the outline and the roof.');
  }
  return t('Das hat nicht geklappt. Bitte versuchen Sie es noch einmal.', 'That did not work. Please try again.');
}
