import { expect, test, type Page } from '@playwright/test';

/** An empty canvas makes a tiny picture, the house with its garden a large one. */
const drawn = (page: Page) => expect.poll(async () => (await page.locator('canvas').screenshot()).length, { timeout: 30_000 }).toBeGreaterThan(150_000);

test('the 3D view comes back after the device took its graphics memory away', async ({ page }) => {
  await page.goto('/planer');
  await drawn(page);
  const canvas = await page.locator('canvas').elementHandle();
  await canvas!.evaluate((c) => (c as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext());
  await expect.poll(() => canvas!.evaluate((c) => c.isConnected)).toBe(false);
  await drawn(page);
});

test('a browser without 3D gets a picture of the house, and the planner still works', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto('/');
  await expect(page.getByRole('img', { name: /28 Solarmodulen/ })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Uhrzeit am 14. Mai' })).toHaveAttribute('aria-valuetext', /^13:30/);
  await page.goto('/planer');
  await expect(page.getByText('Dieser Browser kann keine 3D-Ansicht zeigen')).toBeVisible();
  await page.getByRole('button', { name: 'Von oben' }).click();
  await expect(page.getByText('Dieser Browser kann keine 3D-Ansicht zeigen')).toBeHidden();
  await expect(page.getByRole('group', { name: 'Dach von oben, Norden ist oben' })).toBeVisible();
});

test('time and day of the sun change with the arrow keys', async ({ page }) => {
  await page.goto('/planer');
  const time = page.getByRole('slider', { name: 'Uhrzeit' });
  await expect(time).toHaveAttribute('aria-valuetext', /^15:30/);
  await time.press('ArrowRight');
  await expect(time).toHaveAttribute('aria-valuetext', /^15:45/);
  const day = page.getByRole('slider', { name: 'Tag' });
  const before = await day.inputValue();
  await day.press('ArrowRight');
  await expect(day).not.toHaveValue(before);
});

test.describe('on a sharp screen without a graphics card', () => {
  test.use({ deviceScaleFactor: 2 });
  test('the view gives up pixels while it moves and is sharp again at rest', async ({ page }) => {
    const ratio = () => page.locator('canvas').evaluate((c) => (c as HTMLCanvasElement).width / c.clientWidth);
    await page.goto('/');
    await expect.poll(ratio, { timeout: 30_000 }).toBeCloseTo(1.75, 2);
    await page.getByRole('heading', { name: 'Haus nachbauen' }).scrollIntoViewIfNeeded();
    await expect.poll(ratio, { timeout: 60_000, intervals: [100] }).toBeLessThan(1.2);
    await expect.poll(ratio, { timeout: 60_000 }).toBeCloseTo(1.75, 2);
  });
});
