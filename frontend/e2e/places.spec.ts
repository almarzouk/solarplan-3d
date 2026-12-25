import { expect, test } from '@playwright/test';
import { count, step } from './helpers';

// The address service and the aerial image are outside services; everything else is real.
test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/designer/address-search', (r) =>
    r.fulfill({ json: { items: [{ label: 'Musterweg 7, 53115 Bonn', lat: 50.734079, lon: 7.094727, state: 'NW', exact: true }], attribution: '© OpenStreetMap' } }),
  );
  await page.route('**/api/v1/designer/aerial/**', (r) => r.fulfill({ status: 503, json: { code: 'aerial_down' } }));
});

test('visitor finds the own house on the official model and calculates it', async ({ page }) => {
  await page.goto('/planer');
  await page.getByLabel('Adresse suchen').fill('Musterweg 7 Bonn');
  await page.getByRole('button', { name: 'Suchen' }).click();
  await page.getByRole('button', { name: 'Musterweg 7, 53115 Bonn' }).click();
  await page.getByRole('button', { name: /^Gebäude 1:/ }).click();
  await expect(page.getByText('Ihr Gebäude aus dem amtlichen 3D-Modell')).toBeVisible();
  await expect(page.getByText('Geobasis NRW, dl-de/zero-2-0').first()).toBeVisible();

  await step(page, 'Module');
  await page.getByRole('button', { name: /Dachfläche R\d.*belegen/ }).first().click();
  await expect(count(page)).not.toHaveText('0');
  await step(page, 'Verbrauch');
  await page.getByRole('button', { name: 'Ertrag und Ersparnis berechnen' }).click();
  await page.waitForURL(/\/ergebnis\//);
  await expect(page.getByText('Solarstrom im Jahr')).toBeVisible({ timeout: 90_000 });
});

test('company uploads a meter file; a wrong file is explained', async ({ page }) => {
  await page.goto('/planer');
  await page.getByRole('radio', { name: 'Gewerbe', exact: true }).check();
  await step(page, 'Module');
  await page.getByRole('radio', { name: 'Anzahl', exact: true }).check();
  await page.getByLabel('Module je Fläche').fill('20');
  await page.getByRole('button', { name: /^Flachdach R1.*belegen/ }).click();
  await expect(count(page)).toHaveText('20');

  await step(page, 'Verbrauch');
  await page.getByRole('radio', { name: 'Lastgang (CSV)' }).check();
  const input = page.getByLabel('Lastgang als CSV-Datei');
  await input.setInputFiles({ name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from('Datum;kW\n01.01.2025 00:00;1\n') });
  await expect(page.getByText('Die Datei muss ein ganzes Jahr in 15-Minuten-Werten enthalten.')).toBeVisible();
  const example = await page.request.get('/api/v1/meter-uploads/example.csv');
  await input.setInputFiles({ name: 'lastgang.csv', mimeType: 'text/csv', buffer: await example.body() });
  await expect(page.getByText(/kWh im Jahr$/)).toBeVisible();
  await page.getByRole('button', { name: 'Ertrag und Ersparnis berechnen' }).click();
  await page.waitForURL(/\/ergebnis\//);
  await expect(page.getByText('Solarstrom im Jahr')).toBeVisible({ timeout: 90_000 });
});

test('first visitor at a place waits for the survey, and hears when it does not answer', async ({ page }) => {
  let asked = 0;
  await page.route('**/api/v1/designer/buildings', async (r) => {
    asked += 1;
    if (asked < 3) await r.fulfill({ json: { status: 'loading', items: [], sources: [] } });
    else await r.fallback();
  });
  const search = async () => {
    await page.getByLabel('Adresse suchen').fill('Musterweg 7 Bonn');
    await page.getByRole('button', { name: 'Suchen' }).click();
    await page.getByRole('button', { name: 'Musterweg 7, 53115 Bonn' }).click();
  };
  await page.goto('/planer');
  await search();
  await expect(page.getByText('Die amtlichen Gebäudemodelle für diesen Ort werden geholt.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Gebäude 1:/ })).toBeVisible();
  expect(asked).toBeGreaterThanOrEqual(3);

  await page.route('**/api/v1/designer/buildings', (r) => r.fulfill({ json: { status: 'unavailable', items: [], sources: [] } }));
  await search();
  await expect(page.getByText('Die amtlichen Gebäudemodelle sind gerade nicht erreichbar')).toBeVisible();
});

test('a link with an address opens the planner at that building', async ({ page }) => {
  await page.goto('/planer?gebaeude=halle#adresse=Musterweg%207,%2053115%20Bonn');
  await expect(page.getByText('Ihr Gebäude aus dem amtlichen 3D-Modell')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Gebäude 1:/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Adresse suchen')).toHaveValue('Musterweg 7, 53115 Bonn');
  await expect(page.getByRole('radio', { name: 'Gewerbe', exact: true })).toBeChecked();
  expect(new URL(page.url()).pathname + new URL(page.url()).search + new URL(page.url()).hash).toBe('/planer');

  // Another building can still be chosen, and the link does not take it back.
  await page.getByRole('button', { name: /^Gebäude 2:/ }).click();
  await expect(page.getByRole('button', { name: /^Gebäude 2:/ })).toHaveAttribute('aria-pressed', 'true');
});

test('the link for a company takes the hall and not the small office in front of it', async ({ page }) => {
  let use: string | null = 'home';
  await page.route('**/api/v1/designer/buildings', async (r) => {
    const response = await r.fetch();
    const body = await response.json();
    expect(body.items[1].attached).toBe(true);
    body.items[1] = { ...body.items[1], use, height: 8, footprint: [[8, -10], [23, -10], [23, 10], [8, 10]] }; // the sample has no hall
    await r.fulfill({ response, json: body });
  });
  const link = '/planer?gebaeude=halle#adresse=Musterweg%207,%2053115%20Bonn';
  await page.goto(link);
  await expect(page.getByRole('button', { name: /^Gebäude 1:/ })).toHaveAttribute('aria-pressed', 'true'); // people live next door
  for (use of ['work', null]) {
    await page.goto('/');
    await page.goto(link);
    await expect(page.getByRole('button', { name: /^Gebäude 2:/ })).toHaveAttribute('aria-pressed', 'true');
  }
  // A home is the building at the address itself, also when the link is opened in the planner that is already there.
  await page.getByRole('radio', { name: 'Wohnhaus', exact: true }).check();
  await page.goto('/planer#adresse=Musterweg%207,%2053115%20Bonn');
  await expect(page.getByRole('button', { name: /^Gebäude 1:/ })).toHaveAttribute('aria-pressed', 'true');
  await page.unrouteAll({ behavior: 'wait' }); // the page may still be asking once more
});
