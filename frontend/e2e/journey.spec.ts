import { expect, test } from '@playwright/test';
import { count, login, planAndCalculate, step } from './helpers';

test('visitor models a house, places modules and gets a result', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('main').getByRole('link', { name: 'Dach planen' }).click();
  await page.waitForURL('/planer');

  await page.getByLabel('Oder Ort wählen').selectOption('Heidelberg');
  await page.getByRole('radio', { name: 'Walm', exact: true }).check();
  await page.getByRole('radio', { name: 'Sattel', exact: true }).check();
  await page.getByLabel('Länge der Traufe').fill('12,5');

  await step(page, 'Hindernisse');
  await page.getByLabel('Oder ohne Maus auf eine Dachfläche setzen').selectOption({ label: 'Schornstein: Dachfläche R1, S, 38°' });
  await page.getByRole('button', { name: 'Baum', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Baum T1' })).toBeVisible();

  await step(page, 'Module');
  await page.getByRole('button', { name: /Dachfläche R1.*belegen/ }).click();
  await expect(count(page)).not.toHaveText('0');
  const full = Number(await count(page).textContent());
  await page.getByRole('radio', { name: 'Anzahl', exact: true }).check();
  await page.getByLabel('Module je Fläche').fill('6');
  await page.getByRole('button', { name: /Dachfläche R1.*belegen/ }).click();
  await expect(count(page)).toHaveText('6');
  expect(full).toBeGreaterThan(6);

  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(count(page)).toHaveText(String(full));
  await page.getByRole('button', { name: 'Wiederholen' }).click();
  await expect(count(page)).toHaveText('6');

  await step(page, 'Verbrauch');
  await page.getByLabel('Haushaltsstrom im Jahr').fill('4500');
  await page.getByText('Elektroauto mit Wallbox').click();
  await page.getByRole('button', { name: 'Ertrag und Ersparnis berechnen' }).click();
  await page.waitForURL(/\/ergebnis\//);
  await expect(page.getByText('Solarstrom im Jahr')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText('2,70 kWp')).toBeVisible();
  await expect(page.getByText('Worauf die Rechnung beruht')).toBeVisible();
  await page.getByText('Erträge als Tabelle').click();
  await expect(page.getByRole('region', { name: 'Erträge der Module' }).getByRole('row')).toHaveCount(7);
});

test('modules can be dragged, nudged, turned and deleted; broken rules are reported', async ({ page }) => {
  await page.goto('/planer');
  await step(page, 'Module');
  await page.getByRole('radio', { name: 'Anzahl', exact: true }).check();
  await page.getByLabel('Module je Fläche').fill('4');
  await page.getByRole('button', { name: /Dachfläche R1.*belegen/ }).click();
  await expect(count(page)).toHaveText('4');
  await page.getByRole('button', { name: 'Von oben' }).click();
  const modules = page.locator('svg polygon[style*="move"]');
  await expect(modules).toHaveCount(4);

  const box = (await modules.last().boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 260, box.y + box.height / 2 + 10, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByText(/verletz(t|en) die Abstandsregeln/)).toBeVisible();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.getByText(/verletz(t|en) die Abstandsregeln/)).toBeHidden();

  await modules.last().click();
  await page.getByRole('button', { name: 'Drehen' }).click();
  await page.keyboard.press('Escape');
  await modules.last().click();
  await page.getByRole('button', { name: 'Löschen' }).click();
  await expect(count(page)).toHaveText('3');

  await page.getByRole('button', { name: 'Liste' }).click();
  await page.getByRole('button', { name: 'Modul hinzufügen' }).first().click();
  await expect(count(page)).toHaveText('4');
  await page.getByRole('button', { name: 'Modul 1 entfernen' }).click();
  await expect(count(page)).toHaveText('3');
});

test('a free area is drawn on the roof and filled', async ({ page }) => {
  await page.goto('/planer');
  await step(page, 'Module');
  await page.getByRole('button', { name: 'Von oben' }).click();
  await page.getByRole('button', { name: 'Fläche zeichnen' }).click();
  const roof = (await page.locator('svg[role=group] polygon').first().boundingBox())!;
  for (const [x, y] of [[0.1, 0.1], [0.6, 0.1], [0.6, 0.9], [0.1, 0.9]]) await page.mouse.click(roof.x + roof.width * x, roof.y + roof.height * y);
  await expect(page.getByText(/4 Ecken/)).toBeVisible();
  await page.getByRole('button', { name: 'Fläche belegen' }).click();
  await expect(count(page)).not.toHaveText('0');
  expect(Number(await count(page).textContent())).toBeLessThan(18);
});

test('the roof with the most sun is the first one offered', async ({ page }) => {
  await page.goto('/planer');
  await page.getByLabel('Ausrichtung des Dachs').fill('0');
  await step(page, 'Module');
  const fill = page.getByRole('button', { name: /belegen$/ });
  await expect(fill).toHaveCount(2);
  await expect(fill.first()).toHaveAccessibleName('Dachfläche R2, S, 38° belegen');
});

test('flat roof: rows facing south and east-west', async ({ page }) => {
  await page.goto('/planer');
  await page.getByRole('radio', { name: 'Flach', exact: true }).check();
  await step(page, 'Module');
  await page.getByRole('radio', { name: 'Ost-West', exact: true }).check();
  await page.getByRole('button', { name: /Flachdach R1.*belegen/ }).click();
  await expect(count(page)).not.toHaveText('0');
  expect(Number(await count(page).textContent()) % 2).toBe(0);
});

test('customer saves a design, adds a version and deletes it', async ({ page }) => {
  await login(page, 'kunde');
  await planAndCalculate(page);
  await page.getByRole('button', { name: 'Speichern' }).click();
  const name = `E2E Haus ${Date.now()}`;
  await page.getByLabel('Name des Entwurfs').fill(name);
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await page.waitForURL(/\/konto\//);
  await expect(page.getByRole('heading', { name })).toBeVisible();

  await page.getByRole('button', { name: 'Im Planer öffnen' }).click();
  await expect(page.getByText(`Sie bearbeiten „${name}“.`)).toBeVisible();
  await step(page, 'Verbrauch');
  await page.getByRole('button', { name: 'Ertrag und Ersparnis berechnen' }).click();
  await expect(page.getByText('Solarstrom im Jahr')).toBeVisible({ timeout: 90_000 });
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Als neue Version speichern' }).click();
  await page.waitForURL(/\/konto\//);
  await expect(page.getByLabel('Version')).toHaveValue('2');

  await page.getByRole('button', { name: 'Löschen' }).click();
  await page.getByRole('button', { name: 'Endgültig löschen' }).click();
  await page.waitForURL('/konto');
  await expect(page.getByRole('heading', { name: 'Meine Entwürfe' })).toBeVisible();
  await expect(page.getByText(name)).toBeHidden();
});

test('the page works in English', async ({ page }) => {
  await page.goto('/planer');
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByText('What are you planning?')).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByText('Roof shape')).toBeVisible();
});
