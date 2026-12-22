import { expect, type Page } from '@playwright/test';

export const PASSWORD = process.env.E2E_PRIVATE_PASSWORD ?? '';
export const mail = (who: string) => `${who}@mertenhof-solar.example`;

export async function login(page: Page, who: string) {
  if (!PASSWORD) throw new Error('E2E_PRIVATE_PASSWORD is not set');
  await page.goto('/login');
  await page.getByLabel('E-Mail').fill(mail(who));
  await page.getByLabel('Passwort').fill(PASSWORD);
  await page.getByRole('main').getByRole('button', { name: 'Anmelden' }).click();
  await page.waitForURL(/\/(konto|team|ergebnis)/);
}

export async function step(page: Page, name: 'Gebäude' | 'Hindernisse' | 'Module' | 'Verbrauch') {
  await page.getByLabel('Planungsschritte').getByRole('listitem').getByRole('button', { name: new RegExp(`^\\d\\s*${name}`) }).click();
}

export const count = (page: Page) => page.getByTestId('module-count');

/** From the default house to a finished result, the way a visitor clicks through it. */
export async function planAndCalculate(page: Page) {
  await page.goto('/planer');
  await step(page, 'Module');
  await page.getByRole('button', { name: /Dachfläche R1.*belegen/ }).click();
  await expect(count(page)).not.toHaveText('0');
  await step(page, 'Verbrauch');
  await page.getByRole('button', { name: 'Ertrag und Ersparnis berechnen' }).click();
  await page.waitForURL(/\/ergebnis\//);
  await expect(page.getByText('Solarstrom im Jahr')).toBeVisible({ timeout: 90_000 });
}

export const origin = { origin: 'http://localhost:3880' };
