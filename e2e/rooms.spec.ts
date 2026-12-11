import { expect, test, type Page } from '@playwright/test';
import { query, removeUsers, signedInUser, type TestUser } from './users';

test.describe.configure({ mode: 'serial' });

const ROOM_NAME = 'E2E study room';
let host: TestUser;
let friend: TestUser;
let code: string;

// streamed HTML briefly exists in a hidden node, so only match what's visible
const shown = (page: Page, selector: string) =>
  page.locator(selector).filter({ visible: true });
const status = (page: Page) => shown(page, '[data-testid="room-status"]');
const pill = (page: Page) => shown(page, '[data-testid="active-room-pill"]');
const tile = (page: Page, userId: string) =>
  shown(page, `[data-member-id="${userId}"]`);
const online = (page: Page, userId: string, value: boolean) =>
  tile(page, userId).locator(`[data-online="${value}"]`);
const navbar = (page: Page) => page.locator('#dashboard-top-nav-controls');

/** Frames are really arriving, not just a <video> element on screen. */
async function expectPlayingVideo(page: Page, userId: string) {
  await expect(tile(page, userId)).toHaveAttribute('data-video-state', 'live', {
    timeout: 20_000,
  });
  const position = () =>
    tile(page, userId)
      .locator('video')
      .evaluate((v: HTMLVideoElement) => (v.videoWidth ? v.currentTime : 0));
  const first = await position();
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(first);
}

/** Someone's microphone is attached to a live, playing <audio> element. */
async function expectPlayingAudio(page: Page, userId: string) {
  const audio = page.locator(`audio[data-room-audio="${userId}"]`);
  await expect(audio).toHaveCount(1, { timeout: 20_000 });
  await expect
    .poll(
      () =>
        audio.evaluate((el: HTMLAudioElement) => {
          const stream = el.srcObject as MediaStream | null;
          const track = stream?.getAudioTracks()[0];
          return Boolean(track && track.readyState === 'live' && !el.paused);
        }),
      { timeout: 20_000 },
    )
    .toBe(true);
}

test.beforeAll(async ({ browser, baseURL }) => {
  host = await signedInUser(browser, baseURL!, 'Hana Host');
  friend = await signedInUser(browser, baseURL!, 'Farid Friend');
  const res = await host.page.request.post('/api/rooms', {
    data: { name: ROOM_NAME, isPublic: false },
  });
  expect(res.status()).toBe(201);
  code = (await res.json()).code;
});

test.afterAll(async () => {
  const users = [host, friend].filter(Boolean);
  await Promise.all(users.map((u) => u.context.close()));
  await removeUsers(users);
});

test('a friend who joins by invite link appears without a refresh', async () => {
  await host.page.goto(`/room/${code}`);
  await expect(status(host.page)).toHaveText('Live');

  // private room, and typed in lowercase
  await friend.page.goto(`/room/${code.toLowerCase()}`);
  await friend.page.getByRole('button', { name: 'Join room' }).click();

  await expect(online(host.page, friend.id, true)).toBeVisible();
  await expect(status(friend.page)).toHaveText('Live');
  await expect(online(friend.page, host.id, true)).toBeVisible();
});

test('chat messages arrive both ways', async () => {
  for (const [from, to, text] of [
    [friend, host, 'hello from farid'],
    [host, friend, 'hello from hana'],
  ] as const) {
    await from.page.getByLabel('Chat message').fill(text);
    await from.page.getByRole('button', { name: 'Send' }).click();
    await expect(to.page.getByText(text)).toBeVisible();
  }
});

test('you see a camera even with your own camera off', async () => {
  test.skip(!process.env.LIVEKIT_URL, 'LiveKit is not configured');

  await tile(host.page, host.id)
    .getByRole('button', { name: 'Turn camera on' })
    .click();

  await expectPlayingVideo(host.page, host.id);
  await expectPlayingVideo(friend.page, host.id);
});

test('you hear someone with your own microphone off', async () => {
  test.skip(!process.env.LIVEKIT_URL, 'LiveKit is not configured');

  const ownTile = tile(host.page, host.id);
  await ownTile.getByRole('button', { name: 'Turn microphone on' }).click();

  await expect(tile(friend.page, host.id)).toHaveAttribute('data-mic', 'on');
  await expectPlayingAudio(friend.page, host.id);

  // the mic button sits right of the camera button
  const labels = await ownTile
    .locator('button[aria-label]')
    .evaluateAll((buttons) =>
      buttons.map((b) => b.getAttribute('aria-label') ?? ''),
    );
  const camera = labels.findIndex((l) => l.includes('camera'));
  expect(camera).toBeGreaterThanOrEqual(0);
  expect(labels[camera + 1]).toContain('microphone');
});

test('the microphone stays on across pages until you turn it off', async () => {
  test.skip(!process.env.LIVEKIT_URL, 'LiveKit is not configured');

  // in-app navigation; a full page load would bring the host back muted
  await host.page.getByRole('link', { name: 'Back to rooms' }).click();
  await host.page.getByRole('link', { name: 'Dashboard' }).first().click();
  await expect(host.page).toHaveURL(/\/dashboard$/);
  const inPill = (name: string) =>
    pill(host.page).getByRole('button', { name });
  await expect(inPill('Turn microphone off')).toBeVisible();
  await expectPlayingAudio(friend.page, host.id);

  // the dashboard card is the same one as in the room
  await expectPlayingVideo(host.page, host.id);

  await inPill('Turn microphone off').click();
  await expect(tile(friend.page, host.id)).toHaveAttribute('data-mic', 'off');
  await expect(
    friend.page.locator(`audio[data-room-audio="${host.id}"]`),
  ).toHaveCount(0);

  await inPill('Turn microphone on').click();
  await expect(tile(friend.page, host.id)).toHaveAttribute('data-mic', 'on');

  await tile(host.page, host.id)
    .getByRole('button', { name: 'Turn microphone off' })
    .click();
  await expect(tile(friend.page, host.id)).toHaveAttribute('data-mic', 'off');
});

test('a refresh brings you back with your microphone off', async () => {
  test.skip(!process.env.LIVEKIT_URL, 'LiveKit is not configured');

  await host.page.goto(`/room/${code}`);
  await expect(status(host.page)).toHaveText('Live');
  await tile(host.page, host.id)
    .getByRole('button', { name: 'Turn microphone on' })
    .click();
  await expect(tile(friend.page, host.id)).toHaveAttribute('data-mic', 'on');

  await host.page.reload();
  await expect(status(host.page)).toHaveText('Live');
  await expect(
    tile(host.page, host.id).getByRole('button', {
      name: 'Turn microphone on',
    }),
  ).toBeVisible();
  await expect(tile(friend.page, host.id)).toHaveAttribute('data-mic', 'off');
});

test('the room stays on while you use the rest of the app', async () => {
  await host.page.getByRole('link', { name: 'Back to rooms' }).click();
  await expect(host.page).toHaveURL(/\/rooms$/);
  await expect(pill(host.page)).toContainText(ROOM_NAME);

  await host.page.getByRole('link', { name: 'Leaderboard' }).first().click();
  await expect(host.page).toHaveURL(/\/leaderboard$/);
  await expect(pill(host.page)).toBeVisible();

  await expect(online(friend.page, host.id, true)).toBeVisible();
  if (process.env.LIVEKIT_URL) await expectPlayingVideo(friend.page, host.id);
});

test('a refresh brings you back into the room, camera included', async () => {
  await host.page.reload();
  await expect(pill(host.page)).toContainText(ROOM_NAME);
  await expect(online(friend.page, host.id, true)).toBeVisible();
  if (process.env.LIVEKIT_URL) await expectPlayingVideo(friend.page, host.id);
});

test('the timer shows up for others and syncs across tabs', async () => {
  await navbar(host.page)
    .getByRole('button', { name: 'Start study timer' })
    .click();
  await expect(pill(host.page)).toContainText(/\d{2}:\d{2}:\d{2}/);

  const theirView = () => tile(friend.page, host.id).textContent();
  const before = await theirView();
  await expect.poll(theirView, { timeout: 5_000 }).not.toBe(before);

  const secondTab = await host.context.newPage();
  await secondTab.goto('/dashboard');
  await navbar(secondTab)
    .getByRole('button', { name: 'Stop study timer' })
    .click();
  await expect(
    navbar(host.page).getByRole('button', { name: 'Start study timer' }),
  ).toBeVisible({ timeout: 5_000 });
  await secondTab.close();
});

test('dashboard boards update live, and study time is credited to the room', async () => {
  await host.page.getByRole('link', { name: 'Dashboard' }).first().click();
  await expect(tile(host.page, friend.id)).toContainText('00:00:00');

  await friend.page.request.post('/api/study-timer', {
    data: { action: 'start' },
  });
  await expect(tile(host.page, friend.id)).not.toContainText('00:00:00', {
    timeout: 5_000,
  });
  await friend.page.waitForTimeout(11_000); // under 10 s isn't saved
  await friend.page.request.post('/api/study-timer', {
    data: { action: 'stop' },
  });

  await expect
    .poll(() =>
      query(
        `SELECT r."code" FROM "focus_sessions" f
         JOIN "rooms" r ON r."id" = f."roomId" WHERE f."userId" = $1`,
        [friend.id],
      ),
    )
    .toEqual([{ code }]);
});

test('exiting from the navbar pill shows you offline', async () => {
  await pill(host.page).getByRole('button', { name: 'Room menu' }).click();
  await pill(host.page).getByRole('button', { name: 'Exit room' }).click();

  await expect(pill(host.page)).toBeHidden();
  await expect(online(friend.page, host.id, false)).toBeVisible();
});

test('turning the mic on from the dashboard enters the room', async () => {
  test.skip(!process.env.LIVEKIT_URL, 'LiveKit is not configured');

  await tile(host.page, host.id)
    .getByRole('button', { name: 'Turn microphone on' })
    .click();

  await expect(pill(host.page)).toBeVisible();
  await expect(tile(friend.page, host.id)).toHaveAttribute('data-mic', 'on');

  await pill(host.page).getByRole('button', { name: 'Room menu' }).click();
  await pill(host.page).getByRole('button', { name: 'Exit room' }).click();
  await expect(pill(host.page)).toBeHidden();
});

test('opening the room in another tab moves the session there', async () => {
  const secondTab = await friend.context.newPage();
  await secondTab.goto(`/room/${code}`);
  await expect(status(secondTab)).toHaveText('Live');
  await expect(friend.page.getByText('Active in another tab')).toBeVisible();

  await friend.page.getByRole('button', { name: 'Use here' }).click();
  await expect(status(friend.page)).toHaveText('Live');
  await secondTab.close();
});

test('a kicked member is removed at once, even from another page', async () => {
  await host.page.goto(`/room/${code}`);
  await expect(status(host.page)).toHaveText('Live');
  await friend.page.getByRole('link', { name: 'Back to rooms' }).click();
  await expect(pill(friend.page)).toBeVisible();

  const res = await host.page.request.delete(
    `/api/rooms/${code}/members/${friend.id}`,
  );
  expect(res.ok()).toBe(true);

  await expect(
    friend.page.getByText('You were removed from the room'),
  ).toBeVisible({ timeout: 5_000 });
  await expect(pill(friend.page)).toBeHidden();
  await expect(tile(host.page, friend.id)).toHaveCount(0);
});

test('nothing threw along the way', () => {
  expect(host.errors).toEqual([]);
  expect(friend.errors).toEqual([]);
});
