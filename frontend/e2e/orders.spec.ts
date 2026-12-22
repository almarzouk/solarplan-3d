import { devices, expect, test, type Browser, type Page } from '@playwright/test';
import { login, origin, planAndCalculate, step } from './helpers';

/** Every person works in an own browser, as in real life. */
async function as(browser: Browser, who: string, options = {}): Promise<Page> {
  const page = await (await browser.newContext({ baseURL: 'http://localhost:3880', locale: 'de-DE', timezoneId: 'Europe/Berlin', ...options })).newPage();
  await login(page, who);
  return page;
}
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

test('from the design to the running system', async ({ browser }) => {
  test.setTimeout(300_000);
  const customer = await as(browser, 'kunde');
  await planAndCalculate(customer);
  await customer.getByRole('button', { name: 'Speichern' }).click();
  const name = `E2E Auftrag ${Date.now()}`;
  await customer.getByLabel('Name des Entwurfs').fill(name);
  await customer.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await customer.waitForURL(/\/konto\/[0-9a-f-]{36}$/);

  await customer.getByRole('button', { name: 'Angebot anfordern' }).click();
  const form = customer.getByRole('dialog');
  await form.getByLabel('Straße und Hausnummer der Anlage').fill('Musterweg 7');
  await form.getByLabel('Postleitzahl').fill('53111');
  await form.getByLabel('Ort', { exact: true }).fill('Bonn');
  await form.getByLabel('Telefon für Rückfragen').fill('0151 0001234');
  await expect(form.getByRole('button', { name: 'Angebot anfordern' })).toBeDisabled();
  await form.getByText('Meine Angaben dürfen für das Angebot verwendet werden.').click();
  await form.getByRole('button', { name: 'Angebot anfordern' }).click();
  await customer.waitForURL(/\/konto\/vorgang\//);
  await expect(customer.getByRole('heading', { name: 'Wir prüfen Ihren Entwurf' })).toBeVisible();
  const id = customer.url().split('/').pop()!;
  const code = (await customer.getByRole('heading', { level: 1 }).textContent())!.replace('Vorgang ', '');

  // The planner corrects the design in the same planner and sends the quote.
  const planner = await as(browser, 'planung');
  await planner.goto('/team/vorgaenge');
  await planner.getByLabel('Suche nach Kunde oder Ort').fill('Musterweg 7');
  await planner.getByRole('link', { name: code }).click();
  await planner.getByRole('button', { name: 'Im Planer öffnen' }).click();
  await expect(planner.getByText(`Sie bearbeiten „${code}“.`)).toBeVisible();
  await step(planner, 'Module');
  const before = Number(await planner.getByTestId('module-count').textContent());
  await planner.getByRole('button', { name: 'Liste' }).click();
  await planner.getByRole('button', { name: 'Modul 1 entfernen' }).click();
  await expect(planner.getByTestId('module-count')).toHaveText(String(before - 1));
  await step(planner, 'Verbrauch');
  await planner.getByRole('button', { name: 'Ertrag und Ersparnis berechnen' }).click();
  await expect(planner.getByText('Solarstrom im Jahr')).toBeVisible({ timeout: 90_000 });
  await planner.getByRole('button', { name: 'Speichern' }).click();
  await planner.getByLabel('Was haben Sie geändert?').fill('Ein Modul weniger wegen des Antennenmasts.');
  await planner.getByRole('button', { name: 'Neue Version speichern' }).click();
  await planner.waitForURL(`/team/vorgaenge/${id}`);
  await planner.getByRole('button', { name: 'Angebot erstellen und senden' }).click();
  await expect(planner.getByRole('heading', { name: /^Angebot A-/ })).toBeVisible();

  await customer.reload();
  await expect(customer.getByText('Ein Modul weniger wegen des Antennenmasts.')).toBeVisible();
  await expect(customer.getByRole('heading', { name: 'Ihr Angebot ist da' })).toBeVisible();
  const total = await customer.getByTestId('quote-total').textContent();
  const pdf = await customer.request.get(`/api/v1/projects/${id}/quotes/1/pdf`);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
  await customer.getByRole('button', { name: 'Angebot annehmen' }).click();
  await customer.getByText('Ich habe das Angebot als PDF gelesen.').click();
  await customer.getByRole('button', { name: 'Zahlungspflichtig beauftragen' }).click();
  await expect(customer.getByRole('heading', { name: 'Danke für Ihren Auftrag' })).toBeVisible();
  await expect(customer.getByTestId('quote-total')).toHaveText(total!);

  // No date before the roof is confirmed, neither on the page nor through the API.
  await planner.reload();
  await expect(planner.getByText('Erst das Aufmaß bestätigen, dann lässt sich der Termin vergeben.')).toBeVisible();
  const installers = await (await planner.request.get('/api/v1/projects/installers')).json();
  const milan = installers.find((i: { name: string }) => i.name === 'Milan Monteur').id;
  const early = await planner.request.post(`/api/v1/projects/${id}/schedule`, { headers: origin, data: { installer_id: milan, starts_on: today(), days: 1 } });
  expect((await early.json()).code).toBe('not_measured');
  await planner.getByLabel('Interne Notiz').fill('Sparren 70 cm');
  await planner.getByRole('button', { name: 'Aufmaß speichern' }).click();
  await planner.getByLabel('Montageleitung').selectOption({ label: 'Milan Monteur' });
  await planner.getByLabel('Erster Tag').fill(today());
  await planner.getByLabel('Tage', { exact: true }).fill('1');
  await planner.getByRole('button', { name: 'Termin festlegen' }).click();
  await expect(planner.getByRole('heading', { name: /^Montage ab / })).toBeVisible();

  // The installer works on a phone, sees the plan and no price anywhere.
  const phone = await as(browser, 'montage', { ...devices['Pixel 7'] });
  const seen: string[] = [];
  phone.on('response', async (r) => {
    if (r.url().includes('/api/')) seen.push(await r.text().catch(() => ''));
  });
  await phone.goto('/team');
  await phone.getByRole('link', { name: new RegExp(code) }).click();
  await expect(phone.getByRole('img', { name: /Dachplan von oben/ })).toBeVisible();
  await expect(phone.getByText('Sparren 70 cm')).toBeVisible();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const text = await phone.getByRole('main').innerText();
  expect(text).not.toMatch(/€|Preis/);
  expect(seen.join()).not.toMatch(/"(cost|total|net|vat|price_ct|price_list|quotes)"/);
  for (const path of [`projects/${id}`, `projects/${id}/quotes/1/pdf`, `projects/${id}/design`]) expect((await phone.request.get(`/api/v1/${path}`)).status()).toBe(404);
  expect((await phone.request.get('/api/v1/projects')).status()).toBe(403);

  const done = phone.getByRole('button', { name: 'Protokoll abschließen' });
  await expect(done).toBeDisabled();
  await phone.getByLabel('Leerlauf (V)').fill('412,5');
  await phone.reload(); // a draft survives a lost page
  await expect(phone.getByLabel('Leerlauf (V)')).toHaveValue('412,5');
  await phone.getByLabel('Kurzschluss (A)').fill('13,7');
  await phone.getByLabel('Isolation (MΩ)').fill('180');
  await phone.getByText('Polung richtig').click();
  for (const box of await phone.getByRole('group', { name: 'Prüfungen' }).getByRole('checkbox').all()) await box.check();
  await phone.getByLabel('Seriennummer Wechselrichter').fill('MH1234567');
  await phone.getByLabel('Zählernummer').fill('1EMH0012345');
  await phone.getByLabel('Zählerstand (kWh)').fill('0,4');
  await phone.getByLabel(/^Abgenommen von/).fill('Petra Privatkundin');
  await done.click();
  await expect(phone.getByRole('heading', { name: /^In Betrieb seit/ })).toBeVisible();

  await customer.reload();
  await expect(customer.getByRole('heading', { name: 'Jetzt im Marktstammdatenregister eintragen' })).toBeVisible();
  await expect(customer.getByText(/^Frist: .*noch (2[89]|3[01]) Tage$/)).toBeVisible();
  expect(await (await customer.request.get(`/api/v1/projects/${id}/registration.ics`)).text()).toContain('BEGIN:VALARM');
  await customer.getByLabel('MaStR-Nummer der Anlage (freiwillig)').fill('SEE912345678901');
  await customer.getByRole('button', { name: 'Ich habe die Anlage eingetragen' }).click();
  await expect(customer.getByRole('heading', { name: 'Ihre Anlage läuft und ist eingetragen' })).toBeVisible();

  // Another customer reaches nothing of it.
  const other = await as(browser, 'kunde2');
  await other.goto(`/konto/vorgang/${id}`);
  await expect(other.getByText('Vorgang wurde nicht gefunden.')).toBeVisible();
  for (const path of ['', '/design', '/quotes/1/pdf', '/protocol.pdf', '/registration.ics']) expect((await other.request.get(`/api/v1/projects/${id}${path}`)).status()).toBe(404);
  expect((await other.request.post(`/api/v1/projects/${id}/cancel`, { headers: origin, data: {} })).status()).toBe(404);
});

test('customer declines a quote', async ({ browser }) => {
  const customer = await as(browser, 'kunde');
  const list = await (await customer.request.get('/api/v1/designs')).json();
  let id = '';
  for (const d of list.items) {
    const r = await customer.request.post('/api/v1/projects', { headers: origin, data: { design_id: d.id, phone: '0151 0001234', street: 'Musterweg 9', postcode: '53111', town: 'Bonn', consent: true } });
    if (r.status() === 201) id = (await r.json()).id;
    if (id) break;
  }
  expect(id).not.toBe('');
  const planner = await as(browser, 'planung');
  await planner.goto(`/team/vorgaenge/${id}`);
  await planner.getByRole('button', { name: 'Angebot erstellen und senden' }).click();
  await expect(planner.getByRole('heading', { name: /^Angebot A-/ })).toBeVisible();
  await customer.goto(`/konto/vorgang/${id}`);
  await customer.getByRole('button', { name: 'Ablehnen' }).click();
  await customer.getByLabel('Grund (freiwillig)').fill('Zu groß');
  await customer.getByRole('dialog').getByRole('button', { name: 'Angebot ablehnen' }).click();
  await expect(customer.getByRole('heading', { name: 'Sie haben das Angebot abgelehnt' })).toBeVisible();
});

test('every demo role finds examples', async ({ page }) => {
  const enter = async (name: string) => {
    await page.goto('/login');
    await page.getByRole('button', { name: `Als ${name} ansehen` }).click();
    await page.waitForURL(/\/(konto|team)/);
  };
  await enter('Kundin');
  for (const s of ['Angebot liegt vor', 'Beauftragt', 'Montage geplant', 'In Betrieb']) await expect(page.getByText(s, { exact: true }).first()).toBeVisible();
  await page.getByRole('link', { name: /Angebot liegt vor/ }).click();
  await expect(page.getByRole('button', { name: 'Angebot annehmen' })).toBeDisabled();
  await enter('Planer');
  await expect(page.getByText('Montagen geplant')).toBeVisible();
  await enter('Monteur');
  await expect(page.getByRole('heading', { name: 'Anstehend' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Montage geplant/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /In Betrieb/ }).first()).toBeVisible();
});
