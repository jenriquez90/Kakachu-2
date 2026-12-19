import { expect, test } from '@playwright/test';

test('menu lists the official maps and a run scores points', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Pick a map' })).toBeVisible();
  for (const name of ['Classic', 'First Flush', 'Plunger Parade', 'The Big Clog']) {
    await expect(page.locator('.map-card', { hasText: name })).toBeVisible();
  }

  await page.locator('.map-card', { hasText: 'Classic' }).click();
  await expect(page.locator('#map-name')).toHaveText('Classic');
  await page.keyboard.press('Space');
  await expect
    .poll(async () => Number(await page.locator('#score').textContent()), { timeout: 5000 })
    .toBeGreaterThan(30);

  await page.keyboard.press('KeyP');
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Pick a map' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a course ends with a results screen and saves the best score', async ({ page }) => {
  await page.goto('./');
  await page.locator('.map-card', { hasText: 'First Flush' }).click();
  // Without jumping, the first plunger ends the run.
  await expect(page.getByRole('heading', { name: 'Game over!' })).toBeVisible({ timeout: 15000 });
  const best = Number(await page.locator('#best').textContent());
  expect(best).toBeGreaterThan(0);
  expect(await page.evaluate(() => localStorage.getItem('kakachu.best.first-flush'))).toBe(
    String(best),
  );
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Game over!' })).toBeHidden();
});

test('deep link ?level= opens the map', async ({ page }) => {
  await page.goto('./?level=plunger-parade');
  await expect(page.getByRole('heading', { name: 'Plunger Parade' })).toBeVisible();
});
