import { expect, test } from '@playwright/test';

test('place obstacles, see checks, watch the solver finish', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/editor.html');
  const checks = page.locator('#checks');
  await expect(checks).toContainText('Beatable');

  // Start from an empty map, then add a paper.
  await page.getByRole('button', { name: 'New map' }).click();
  await page.getByRole('button', { name: 'Click again to discard' }).click();
  await expect(checks).toContainText('0 item(s)');
  await page.getByLabel('Length (px)').fill('2400');
  await expect(checks).toContainText('2400 px');
  await page.getByRole('button', { name: /Paper/ }).click();
  const timeline = page.locator('#timeline');
  const box = (await timeline.boundingBox())!;
  await timeline.click({ position: { x: box.width * 0.4, y: 100 } });
  await expect(checks).toContainText('1 item(s)');
  await expect(page.locator('#selection')).toBeVisible();

  // Without a username, submitting is blocked.
  await expect(checks).toContainText('GitHub username');
  await expect(page.getByRole('button', { name: 'Submit to the community' })).toBeDisabled();

  await page.getByRole('button', { name: 'Watch a solution' }).click();
  await expect(page.getByRole('heading', { name: 'The solver made it.' })).toBeVisible({
    timeout: 25000,
  });
  expect(errors).toEqual([]);
});
