import { expect, test, type Page } from '@playwright/test';
import { removeUsers, signedInUser, type TestUser } from './users';

let user: TestUser;

test.beforeAll(async ({ browser, baseURL }) => {
  user = await signedInUser(browser, baseURL!, 'Phone Person');
  // a saved lecture, so the dashboard shows a real player
  await user.page.goto('/dashboard');
  await user.page.evaluate(() =>
    localStorage.setItem(
      'swm:dashboard-lecture',
      JSON.stringify({
        id: 'e2e',
        embedUrl:
          'https://www.youtube.com/embed/aqz-KE-bpKQ?rel=0&modestbranding=1',
        url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
        label: 'E2E lecture',
      }),
    ),
  );
});

test.afterAll(async () => {
  await user.context.close();
  await removeUsers([user]);
});

async function box(page: Page, selector: string) {
  return page
    .locator(selector)
    .filter({ visible: true })
    .first()
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, width: r.width, height: r.height };
    });
}

for (const size of [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
]) {
  test(`the lecture player is 16:9 at ${size.width}x${size.height}`, async () => {
    await user.page.setViewportSize(size);
    await user.page.goto('/dashboard');
    const player = await box(user.page, 'iframe[title="YouTube player"]');
    expect(player.width / player.height).toBeCloseTo(16 / 9, 1);
  });
}

test('on a phone the todo strip starts below the first screen and the dock stays put', async () => {
  const { page } = user;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dashboard');
  const dock = await box(page, 'button[aria-label="Leaderboard"]');
  const todo = await box(page, '[data-testid="dashboard-todo"]');
  expect(todo.top).toBeGreaterThanOrEqual(dock.top);

  await page.locator('[data-testid="dashboard-todo"]').scrollIntoViewIfNeeded();
  await expect(page.locator('[data-testid="dashboard-todo"]')).toBeInViewport();
  expect((await box(page, 'button[aria-label="Leaderboard"]')).top).toBeCloseTo(
    dock.top,
    0,
  );
});

test('the phone drawer is solid, covers the top bar and opens fast', async () => {
  const { page } = user;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dashboard');
  // time the animation, not the page starting up
  await page.waitForLoadState('networkidle');

  // milliseconds from the click until the drawer looks open (90%) and stops moving
  const timing = await page.evaluate(
    () =>
      new Promise<{ looksOpenMs: number; settledMs: number }>((resolve) => {
        const aside = document.getElementById('dashboard-sidebar')!;
        const width = aside.getBoundingClientRect().width;
        const start = performance.now();
        let last = '';
        let changedAt = start;
        let looksOpenMs = Infinity;
        document
          .querySelector<HTMLButtonElement>(
            'button[aria-label="Open navigation menu"]',
          )!
          .click();
        const tick = (now: number) => {
          const value = getComputedStyle(aside).transform;
          const x = value === 'none' ? 0 : new DOMMatrix(value).m41;
          if (looksOpenMs === Infinity && x >= -0.1 * width) {
            looksOpenMs = now - start;
          }
          if (value !== last) {
            last = value;
            changedAt = now;
          }
          if (now - changedAt > 300) {
            resolve({ looksOpenMs, settledMs: changedAt - start });
          } else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
  expect(timing.looksOpenMs).toBeLessThan(200);
  expect(timing.settledMs).toBeLessThan(400);

  // fully opaque: no alpha in the computed colour
  const background = await page
    .locator('#dashboard-sidebar')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(background.includes('/') || background.startsWith('rgba')).toBe(false);

  const topmost = await page.evaluate(() => {
    const nav = document
      .getElementById('dashboard-top-nav-controls')!
      .getBoundingClientRect();
    return document
      .elementFromPoint(nav.left + nav.width / 2, nav.top + nav.height / 2)
      ?.getAttribute('aria-label');
  });
  expect(topmost).toBe('Close navigation');

  // closing: the fading backdrop lets taps through to the page at once
  const backdrop = page.getByRole('button', {
    name: 'Close navigation',
    exact: true,
  });
  // the strip to the right of the drawer, where a person would tap
  await backdrop.click({ position: { x: 370, y: 420 } });
  await expect(backdrop).toHaveCSS('pointer-events', 'none', { timeout: 100 });
  await expect(backdrop).toHaveCount(0);
});
