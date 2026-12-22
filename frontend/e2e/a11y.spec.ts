import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { planAndCalculate, step } from './helpers';

async function clean(page: Page, where: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

test('public pages meet WCAG 2.1 AA checks', async ({ page }) => {
  for (const path of ['/', '/login', '/registrieren', '/quellen', '/datenschutz', '/impressum', '/barrierefreiheit']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await clean(page, path);
  }
});

test('designer steps, views and result meet WCAG 2.1 AA checks', async ({ page }) => {
  await page.goto('/planer');
  for (const name of ['Gebäude', 'Hindernisse', 'Module', 'Verbrauch'] as const) {
    await step(page, name);
    await page.waitForTimeout(400);
    await clean(page, name);
  }
  await step(page, 'Module');
  await page.getByRole('button', { name: /Dachfläche R1.*belegen/ }).click();
  for (const view of ['Von oben', 'Liste']) {
    await page.getByRole('button', { name: view }).click();
    await page.waitForTimeout(400);
    await clean(page, view);
  }
  await planAndCalculate(page);
  await clean(page, 'result');
});

test('staff pages meet WCAG 2.1 AA checks', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Als Verwaltung ansehen' }).click();
  await expect(page.getByRole('heading', { name: 'Übersicht' })).toBeVisible();
  for (const path of ['', '/vorgaenge', '/entwuerfe', '/katalog', '/tarife', '/abstaende', '/nutzer', '/protokoll']) {
    await page.goto(`/team${path}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await clean(page, `/team${path}`);
  }
});

test('orders and appointments meet WCAG 2.1 AA checks', async ({ page }) => {
  for (const [name, list, link] of [['Kundin', '/konto', '/konto/vorgang/'], ['Planer', '/team/vorgaenge', '/team/vorgaenge/'], ['Monteur', '/team', '/team/termine/']]) {
    await page.goto('/login');
    await page.getByRole('button', { name: `Als ${name} ansehen` }).click();
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).not.toHaveText(/Anmelden/);
    await page.goto(list);
    const links = page.locator(`main a[href^="${link}"]`);
    await expect(links.first()).toBeVisible();
    const hrefs = await links.evaluateAll((l) => l.map((a) => a.getAttribute('href')!));
    for (const href of hrefs.slice(0, 4)) {
      await page.goto(href);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await clean(page, href);
    }
  }
});
