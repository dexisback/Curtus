'use client';

import { createAuthClient } from 'better-auth/react';
import { anonymousClient } from 'better-auth/client/plugins';

const baseURL =
  typeof window !== 'undefined'
    ? window.location.origin
    : (process.env.NEXT_PUBLIC_APP_URL ?? '');

export const authClient = createAuthClient({
  baseURL,
  plugins: [anonymousClient()],
});

export const { useSession, signIn, signOut } = authClient;

// — auth-client.ts: Browser uses origin; SSR uses NEXT_PUBLIC_APP_URL from next.config (local vs tunnel).
