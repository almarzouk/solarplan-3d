import { expect, test } from '@playwright/test';
import { login } from './helpers';

const origin = { origin: 'http://localhost:3880' };

test("a customer cannot open or change another customer's design", async ({ browser }) => {
  const a = await browser.newContext();
  const pageA = await a.newPage();
  await login(pageA, 'kunde');
  const list = await (await a.request.get('/api/v1/designs')).json();
  const id = list.items[0].id as string;
  const sim = (await (await a.request.get(`/api/v1/designs/${id}`)).json()).current.simulation_id as string;
  await a.close();

  const b = await browser.newContext();
  const page = await b.newPage();
  await login(page, 'kunde2');
  await page.goto(`/konto/${id}`);
  await expect(page.getByText('Entwurf wurde nicht gefunden.')).toBeVisible();
  const r = b.request;
  expect((await r.get(`/api/v1/designs/${id}`)).status()).toBe(404);
  expect((await r.get(`/api/v1/designs/${id}/versions/1`)).status()).toBe(404);
  expect((await r.get(`/api/v1/simulations/${sim}`)).status()).toBe(404);
  expect((await r.patch(`/api/v1/designs/${id}`, { headers: origin, data: { name: 'x' } })).status()).toBe(404);
  expect((await r.post('/api/v1/designs', { headers: origin, data: { name: 'x', simulation_id: sim } })).status()).toBe(404);
  expect((await r.delete(`/api/v1/designs/${id}`, { headers: origin })).status()).toBe(404);
  await b.close();
});

test('staff area needs the right role', async ({ page }) => {
  await login(page, 'kunde');
  await page.goto('/team/nutzer');
  await expect(page.getByText('Für diesen Bereich fehlt Ihrem Konto die Berechtigung.')).toBeVisible();
  for (const path of ['admin/overview', 'admin/users', 'admin/audit']) expect((await page.request.get(`/api/v1/${path}`)).status()).toBe(403);
  await login(page, 'montage');
  expect((await page.request.get('/api/v1/designs')).status()).toBe(403);
  expect((await page.request.get('/api/v1/admin/catalog')).status()).toBe(403);
});

test('demo accounts open with one click and cannot change anything', async ({ page }) => {
  for (const [name, heading] of [['Kundin', 'Meine Entwürfe'], ['Planer', 'Übersicht'], ['Monteur', 'Meine Termine'], ['Verwaltung', 'Übersicht']]) {
    await page.goto('/login');
    await page.getByRole('button', { name: `Als ${name} ansehen` }).click();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  }
  const denied = await page.request.post('/api/v1/admin/users', { headers: origin, data: { name: 'Neu', email: 'neu@example.com', role: 'admin', password: 'x'.repeat(12) } });
  expect(denied.status()).toBe(403);
  expect((await denied.json()).code).toBe('demo_read_only');
});

test('the browser cannot send yields or prices, nor act from another site', async ({ page }) => {
  await page.goto('/planer');
  await page.getByTestId('kwp').waitFor();
  const forged = await page.request.post('/api/v1/simulations', { headers: origin, data: { segment: 'home', result: { pv_kwh: 99999 }, modules: [] } });
  expect(forged.status()).toBe(422);
  expect((await page.request.post('/api/v1/auth/logout', { headers: { origin: 'https://evil.example' } })).status()).toBe(403);
});
