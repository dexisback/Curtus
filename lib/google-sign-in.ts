'use client';

import { signIn } from '@/lib/auth-client';

/**
 * Sends the browser to Google and back to `next`. Returns an error message
 * when sign-in can't start. A guest's progress moves into the account.
 */
export async function startGoogleSignIn(next: string): Promise<string | null> {
  const origin = window.location.origin;
  try {
    const { data } = await signIn.social({
      provider: 'google',
      callbackURL: `${origin}${next}`,
      errorCallbackURL: `${origin}/login?error=oauth&next=${encodeURIComponent(next)}`,
    });
    if (data && 'url' in data && data.url) {
      window.location.assign(data.url);
      return null;
    }
    return 'OAuth sign-in could not start.';
  } catch {
    return 'OAuth sign-in failed. Please try again.';
  }
}
