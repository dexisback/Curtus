import { test, expect } from '@playwright/test';
import { signedInUser, removeUsers } from './users';

let user: Awaited<ReturnType<typeof signedInUser>>;
test.beforeAll(async ({ browser, baseURL }) => {
  user = await signedInUser(browser, baseURL!, 'Gina Guard');
});
test.afterAll(async () => {
  await user.page.request.post('/api/study-timer', {
    data: { action: 'stop' },
  });
  await removeUsers([user]);
});

test('still-studying prompt: hour mark, answer, laptop sleep, auto-stop', async () => {
  const { page } = user;
  // shift the wall clock only; timers and animation frames run in real time, like after a sleep
  await page.addInitScript(() => {
    const realNow = Date.now.bind(Date);
    const w = window as Window & { skewMs?: number };
    w.skewMs = 0;
    Date.now = () => realNow() + (w.skewMs ?? 0);
  });
  const skip = (ms: number) =>
    page.evaluate((ms) => {
      const w = window as Window & { skewMs?: number };
      w.skewMs = (w.skewMs ?? 0) + ms;
    }, ms);
  await page.request.post('/api/study-timer', { data: { action: 'start' } });
  await page.goto('/dashboard');
  const dialog = page.getByRole('dialog', { name: 'Still studying?' });
  const dockClock = page
    .locator('span[aria-live="polite"]')
    .filter({ visible: true })
    .first();
  const stopButton = page
    .getByRole('button', { name: 'Stop study timer' })
    .filter({ visible: true })
    .first();
  await expect(stopButton).toBeVisible();
  await expect(dockClock).toHaveText(/^00:00:0\d$/);

  await skip(59 * 60_000);
  await expect(dockClock).toHaveText(/^00:59:0\d$/);
  await page.waitForTimeout(1500);
  await expect(dialog).toHaveCount(0);

  await skip(70_000);
  await expect(dialog).toBeVisible();
  await expect(dockClock).toHaveText(/^01:00:\d\d$/);
  await page.waitForTimeout(1200);
  await expect(page.getByText(/Auto-stopping in 11[89]s/)).toBeVisible();

  await page.getByRole('button', { name: 'Yes, I’m still working' }).click();
  await expect(dialog).toHaveCount(0);
  await page.waitForTimeout(2500);
  await expect(dialog).toHaveCount(0);
  await expect(stopButton).toBeVisible();

  // laptop sleeps an hour: no timers ran, the wall clock moved
  await skip(60 * 60_000);
  await expect(dialog).toBeVisible();

  // nobody answers: the timer stops itself
  const stop = page.waitForRequest(
    (r) => r.url().endsWith('/api/study-timer') && r.method() === 'POST',
  );
  await skip(125_000);
  const body = (await stop).postDataJSON();
  expect(body.action).toBe('stop');
  await expect(dialog).toHaveCount(0);
});
