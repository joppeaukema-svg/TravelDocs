import { expect, test } from './fixtures';

// A phone that hasn't promised to keep the app's data (until `grant()`), counting how often it's asked.
function phoneStorage({ installed }: { installed: boolean }) {
  const w = window as unknown as { asks: number; grant: () => void };
  let kept = false;
  w.asks = 0;
  w.grant = () => (kept = true);
  if (installed) Object.defineProperty(navigator, 'standalone', { value: true });
  Object.assign(navigator.storage, {
    persisted: async () => kept,
    persist: async () => {
      w.asks++;
      return kept;
    },
  });
}

test('the app asks to keep its data each time it opens; Today says what to do until the phone agrees', async ({ page }) => {
  await page.addInitScript(phoneStorage, { installed: true });
  await page.goto('/#/trip');
  await page.getByRole('button', { name: 'Try the demo trip' }).click();
  await expect(page.getByText('Imported 7 stays')).toBeVisible();
  await page.goto('/#/today');
  await page.reload();
  await expect.poll(() => page.evaluate(() => (window as unknown as { asks: number }).asks)).toBeGreaterThan(0);

  const warning = page.getByRole('status').filter({ hasText: "This phone may clear the app's data" });
  await expect(warning).toContainText('the whole vault');
  await warning.getByRole('button', { name: "Keep the app's data" }).click();
  await expect(warning).toContainText('The phone said not yet');

  await page.evaluate(() => (window as unknown as { grant: () => void }).grant());
  await warning.getByRole('button', { name: "Keep the app's data" }).click();
  await expect(warning).toHaveCount(0);
});

test('in a browser tab, Today points to the home screen app', async ({ page }) => {
  await page.addInitScript(phoneStorage, { installed: false });
  await page.goto('/#/trip');
  await page.getByRole('button', { name: 'Try the demo trip' }).click();
  await expect(page.getByText('Imported 7 stays')).toBeVisible();
  await page.goto('/#/today');
  await expect(page.getByRole('status').filter({ hasText: 'Open the app from your home screen' })).toContainText('Add to Home Screen');
});

test('a new vault screen says how to get an old vault back', async ({ page }) => {
  await page.goto('/#/docs');
  const help = page.getByRole('status').filter({ hasText: 'Had a vault on this phone before?' });
  await expect(help).toContainText('only a backup file brings it back');
  await help.getByRole('link', { name: 'restore from a backup' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Backup & restore' })).toBeVisible();
});
