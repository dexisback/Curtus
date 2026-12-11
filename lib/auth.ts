import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { nextCookies } from 'better-auth/next-js';
import { anonymous } from 'better-auth/plugins';
import { prisma } from './db';
import { redis } from './redis';
import { buildTrustedAuthOrigins, effectiveBetterAuthUrl } from './auth-urls';
import { moveGuestData } from './guest-merge';
import { logger } from './logger';

const isProd = process.env.NODE_ENV === 'production';
const useRedisAuthStorage =
  (process.env.AUTH_USE_REDIS_SECONDARY ?? '').trim().toLowerCase() === 'true';
const useRedisRateLimitStorage =
  (process.env.AUTH_USE_REDIS_RATELIMIT ?? '').trim().toLowerCase() === 'true';

const hasGoogleAuth = Boolean(
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
);
const hasGitHubAuth = Boolean(
  process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET,
);

const trustedOrigins = buildTrustedAuthOrigins();

function betterAuthSecondaryStorage(r: NonNullable<typeof redis>) {
  return {
    secondaryStorage: {
      get: async (key: string) => {
        const val = await r.get<string>(key);
        return val ?? null;
      },
      set: async (key: string, value: string, ttl?: number) => {
        if (ttl) await r.set(key, value, { ex: ttl });
        else await r.set(key, value);
      },
      delete: async (key: string) => {
        await r.del(key);
      },
      getAndDelete: async (key: string) => {
        const val = await r.getdel(key);
        return val ?? null;
      },
      increment: async (key: string) => {
        return await r.incr(key);
      },
    },
  };
}

const trustedProviders: ('google' | 'github')[] = [];
if (hasGoogleAuth) trustedProviders.push('google');
if (hasGitHubAuth) trustedProviders.push('github');

export const auth = betterAuth({
  database: prismaAdapter(prisma, {
    provider: 'postgresql',
  }),

  baseURL: effectiveBetterAuthUrl(),
  secret: process.env.BETTER_AUTH_SECRET,

  trustedOrigins,

  ...(redis && useRedisAuthStorage ? betterAuthSecondaryStorage(redis) : {}),

  verification: {
    storeInDatabase: true,
  },

  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    // Avoid 431 "Request Header Fields Too Large" from cached session cookie bloat.
    cookieCache: {
      enabled: false,
      maxAge: 0,
    },
  },

  rateLimit: {
    enabled: isProd,
    window: 60,
    max: 100,
    storage: redis && useRedisRateLimitStorage ? 'secondary-storage' : 'memory',
    customRules: {
      '/sign-in/social': { window: 60, max: 5 },
      '/sign-in/anonymous': { window: 60, max: 5 },
      '/sign-out': { window: 60, max: 10 },
      '/callback/*': { window: 60, max: 10 },
      '/get-session': { window: 60, max: 60 },
      '/delete-user': { window: 600, max: 3 },
    },
  },

  socialProviders: {
    ...(hasGoogleAuth
      ? {
          google: {
            clientId: process.env.GOOGLE_CLIENT_ID!,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
          },
        }
      : {}),
    ...(hasGitHubAuth
      ? {
          github: {
            clientId: process.env.GITHUB_CLIENT_ID!,
            clientSecret: process.env.GITHUB_CLIENT_SECRET!,
          },
        }
      : {}),
  },

  account: {
    accountLinking: {
      enabled: true,
      trustedProviders,
    },
  },

  user: {
    deleteUser: {
      enabled: true,
    },
    additionalFields: {
      bio: {
        type: 'string',
        required: false,
        input: false,
      },
      lifetimeFocusMinutes: {
        type: 'number',
        required: false,
        defaultValue: 0,
        input: false,
      },
    },
  },

  advanced: {
    useSecureCookies: isProd,
    ipAddress: {
      ipAddressHeaders: ['x-forwarded-for', 'cf-connecting-ip'],
    },
  },

  plugins: [
    anonymous({
      generateName: () => 'Guest',
      // moveGuestData deletes the guest, only once their data is safe
      disableDeleteAnonymousUser: true,
      onLinkAccount: async ({ anonymousUser, newUser }) => {
        try {
          await moveGuestData(anonymousUser.user.id, newUser.user.id);
        } catch (error) {
          logger.error('Guest data could not be moved', {
            event_name: 'auth.guest_merge_failed',
            message: error instanceof Error ? error.message : String(error),
          });
        }
      },
    }),
    nextCookies(),
  ],
});

// — auth.ts: Better Auth server config (Prisma, Redis cache, OAuth, sessions, rate limits). Builds providers and origins from env.
