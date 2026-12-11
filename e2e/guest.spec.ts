import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { query, removeUsers, signedInUser, type TestUser } from './users';

test.describe.configure({ mode: 'serial' });

let host: TestUser;
let guest: { context: BrowserContext; page: Page; id: string };
let code: string;

const signInDialog = (page: Page) =>
  page.getByRole('dialog', { name: 'Sign in to use rooms' });

test.beforeAll(async ({ browser, baseURL }) => {
  host = await signedInUser(browser, baseURL!, 'Hugo Host');
  const res = await host.page.request.post('/api/rooms', {
    data: { name: 'E2E open room', isPublic: true },
  });
  expect(res.status()).toBe(201);
  code = (await res.json()).code;

  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1280, height: 800 },
  });
  guest = { context, page: await context.newPage(), id: '' };
});

test.afterAll(async () => {
  await guest.context.close();
  if (guest.id) await query('DELETE FROM "users" WHERE "id" = $1', [guest.id]);
  await host.context.close();
  await removeUsers([host]);
});

test('continue as guest lands on the dashboard', async () => {
  const { page } = guest;
  await page.goto('/login');
  await expect(page.getByText('Continue with GitHub')).toHaveCount(0);
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await page.waitForURL('**/dashboard');

  const session = await (
    await page.request.get('/api/auth/get-session')
  ).json();
  expect(session.user.isAnonymous).toBe(true);
  guest.id = session.user.id;

  // the login page stays reachable, and going through it again keeps the same guest
  await page.goto('/login');
  await expect(page).toHaveURL(/\/login/);
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await page.waitForURL('**/dashboard');
  const again = await (await page.request.get('/api/auth/get-session')).json();
  expect(again.user.id).toBe(guest.id);
});

test('the API refuses rooms and friends for guests', async () => {
  const { request } = guest.page;
  const refused = [
    await request.post('/api/rooms', {
      data: { name: 'Nope', isPublic: true },
    }),
    await request.post('/api/rooms/join', { data: { code } }),
    await request.get(`/api/rooms/${code}`),
    await request.get(`/api/rooms/${code}/messages`),
    await request.post(`/api/rooms/${code}/video/token`),
    await request.post('/api/friends', {
      data: { email: 'someone@example.test' },
    }),
    await request.patch('/api/profile', {
      data: { email: 'taken-over@example.test' },
    }),
  ];
  for (const res of refused) {
    expect(res.status(), res.url()).toBe(403);
    expect((await res.json()).code).toBe('ACCOUNT_REQUIRED');
  }
  expect((await request.get('/api/rooms')).ok()).toBe(true);
  expect((await request.get('/api/leaderboard')).ok()).toBe(true);
});

test('a guest can study on their own', async () => {
  const { page } = guest;
  const start = await page.request.post('/api/study-timer', {
    data: { action: 'start' },
  });
  expect(start.ok()).toBe(true);
  const stop = await page.request.post('/api/study-timer', {
    data: { action: 'stop' },
  });
  expect(stop.ok()).toBe(true);
});

test('creating, joining and entering rooms asks a guest to sign in', async () => {
  const { page } = guest;
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Create New' }).click();
  await expect(signInDialog(page)).toBeVisible();
  await expect(
    signInDialog(page).getByRole('button', { name: 'Continue with Google' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(signInDialog(page)).toHaveCount(0);

  await page.goto('/rooms');
  await page
    .getByPlaceholder('Room code or invite link')
    .filter({ visible: true })
    .fill(code);
  await page
    .getByRole('button', { name: 'Join', exact: true })
    .filter({ visible: true })
    .click();
  await expect(signInDialog(page)).toBeVisible();
  await signInDialog(page).getByRole('button', { name: 'Not now' }).click();
  await expect(signInDialog(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/rooms$/);

  await page
    .getByRole('button', { name: 'Enter' })
    .filter({ visible: true })
    .first()
    .click();
  await expect(signInDialog(page)).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto(`/room/${code}`);
  await page.getByRole('button', { name: 'Join room' }).click();
  await expect(signInDialog(page)).toBeVisible();
});

test('the account menu offers sign in instead of sign out', async () => {
  const { page } = guest;
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Account menu' }).click();
  await expect(page.getByText('Sign Out')).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Save your progress' }),
  ).toBeVisible();
});

test('guests stay off leaderboards and friend lists', async () => {
  await query(
    `INSERT INTO "daily_stats" ("id", "userId", "date", "studyDate", "totalSeconds", "totalMinutes")
     VALUES ($1, $2, CURRENT_DATE, CURRENT_DATE, 360000, 6000)
     ON CONFLICT ("userId", "date") DO UPDATE SET "totalSeconds" = 360000, "totalMinutes" = 6000`,
    [`ds_${guest.id}`, guest.id],
  );
  const board = await (
    await guest.page.request.get('/api/leaderboard?period=weekly')
  ).json();
  expect(board.entries.map((e: { userId: string }) => e.userId)).not.toContain(
    guest.id,
  );
  expect(board.me).toBeNull();

  const [{ email }] = await query(
    'SELECT "email" FROM "users" WHERE "id" = $1',
    [guest.id],
  );
  const add = await host.page.request.post('/api/friends', { data: { email } });
  expect(add.status()).toBe(404);
});
