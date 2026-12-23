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
  roof_too_large: 'The roof is larger than 10,000 m². Please plan a part of it.',
  area_too_large: 'This roof area is too large for a suggestion. Please draw the part that shall carry modules.',
  module_retired: 'We no longer offer this module. Please choose another one.',
  busy: 'The server is busy. Please try again in a moment.',
  address_search_busy: 'The address search is busy. Please try again in a moment.',
  address_search_down: 'The address search does not answer. Choose a place or enter coordinates.',
  aerial_down: 'The aerial image is not available right now.',
  unknown_building: 'This building is no longer in the official data.',
  location_mismatch: 'Location and building do not match.',
  meter_gone: 'The meter file is no longer stored. Please upload it again.',
  meter_too_large: 'The file is larger than 4 MB.',
  meter_not_csv: 'This is not a CSV file.',
  meter_too_long: 'The file holds more than one year.',
  meter_too_short: 'The file must hold a whole year of 15-minute values.',
  meter_wrong_step: 'The values must be 15 minutes apart.',
  meter_bad_line: 'A line in the file cannot be read.',
  meter_bad_value: 'The file holds a negative or implausibly large value.',
  meter_gaps: 'More than 5% of the values are missing.',
  meter_empty: 'The file holds almost no consumption. Is the unit right?',
  wrong_state: 'This is not possible at the current stage. Please reload the page.',
  already_requested: 'There is already an order for this design.',
  too_many_requests_open: 'Several requests are already open. Please wait for our quote.',
  roof_deviates: 'The measurement differs from the design. Please save a corrected version first.',
  prices_changed: 'A new price list applies since this calculation. Please calculate the design again.',
  quote_not_open: 'This quote is no longer open. Please reload the page.',
  quote_expired: 'The quote has expired. We are happy to send a new one.',
  quote_changed: 'This is not the quote you read. Please reload the page.',
  contract_on_file: 'There is a contract that we have to keep. Please contact us.',
  not_measured: 'The roof measurement must be confirmed first.',
  date_in_past: 'The date is in the past.',
  installer_busy: 'The installer already has an appointment at that time.',
  bad_commissioning_date: 'Commissioning must be between the first installation day and today.',
  module_count_mismatch: 'The strings must add up to all modules of the system.',
  design_in_use: 'An order is running for this design. Please withdraw the request first.',
  design_in_order: 'An order is running for this design. Save changes as a separate design.',
  meter_too_much: 'The yearly usage is above 2 million kWh. Is the unit right?',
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
    if (e.status < 500 || e.code in EN)
      return t(DE[e.code] ?? e.message, EN[e.code] ?? 'The building cannot be calculated like this. Please check the outline and the roof.');
  }
  return t('Das hat nicht geklappt. Bitte versuchen Sie es noch einmal.', 'That did not work. Please try again.');
}
