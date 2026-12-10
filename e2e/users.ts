import { createHmac, randomBytes } from 'node:crypto';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { Client } from 'pg';

export type TestUser = {
  id: string;
  context: BrowserContext;
  page: Page;
  /** Uncaught errors from this user's pages. */
  errors: string[];
};

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for end-to-end tests`);
  return value;
}

export async function query(sql: string, params: unknown[]) {
  const db = new Client({ connectionString: requiredEnv('DATABASE_URL') });
  await db.connect();
  try {
    return (await db.query(sql, params)).rows;
  } finally {
    await db.end();
  }
}

/** Creates a user with a session, skipping OAuth. */
export async function signedInUser(
  browser: Browser,
  baseURL: string,
  name: string,
): Promise<TestUser> {
  const id = `e2e_${randomBytes(8).toString('hex')}`;
  const token = randomBytes(24).toString('hex');
  await query(
    `INSERT INTO "users" ("id", "email", "name", "updatedAt")
     VALUES ($1, $2, $3, now())`,
    [id, `${id}@example.test`, name],
  );
  await query(
    `INSERT INTO "session" ("id", "userId", "token", "expiresAt", "updatedAt")
     VALUES ($1, $2, $3, now() + interval '1 day', now())`,
    [`s_${id}`, id, token],
  );

  const context = await browser.newContext({
    baseURL,
    permissions: ['camera', 'microphone'],
    viewport: { width: 1280, height: 800 },
  });
  const signature = createHmac('sha256', requiredEnv('BETTER_AUTH_SECRET'))
    .update(token)
    .digest('base64');
  // production builds use the __Secure- name
  await context.addCookies(
    ['better-auth.session_token', '__Secure-better-auth.session_token'].map(
      (cookie) => ({
        name: cookie,
        value: encodeURIComponent(`${token}.${signature}`),
        domain: new URL(baseURL).hostname,
        path: '/',
        httpOnly: true,
        secure: cookie.startsWith('__Secure-'),
        sameSite: 'Lax' as const,
      }),
    ),
  );

  const errors: string[] = [];
  context.on('weberror', (e) => errors.push(e.error().message));
  return { id, context, page: await context.newPage(), errors };
}

export async function removeUsers(users: TestUser[]) {
  const ids = users.map((u) => u.id);
  await query('DELETE FROM "rooms" WHERE "hostId" = ANY($1)', [ids]);
  await query('DELETE FROM "users" WHERE "id" = ANY($1)', [ids]);
}
