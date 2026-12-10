const VERCEL_SUFFIX = '.vercel.app';

function stripAuthOrigin(u: string | undefined): string {
  return (u ?? '').trim().replace(/\/$/, '');
}

function splitList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => stripAuthOrigin(s))
    .filter(Boolean);
}

export function getSocketCorsOrigins(): string[] {
  const set = new Set<string>();
  const add = (raw?: string) => {
    const o = stripAuthOrigin(raw);
    if (o) set.add(o);
  };

  for (const o of splitList(process.env.SOCKET_ALLOWED_ORIGINS)) add(o);
  for (const o of splitList(process.env.CORS_ORIGINS)) add(o);

  add(process.env.BETTER_AUTH_URL_LOCAL);
  add(process.env.BETTER_AUTH_TUNNEL_URL);
  add(process.env.NEXT_PUBLIC_APP_URL_LOCAL);
  add(process.env.NEXT_PUBLIC_APP_TUNNEL_URL);
  add(process.env.BETTER_AUTH_URL);
  add(process.env.NEXT_PUBLIC_APP_URL);

  if (process.env.NODE_ENV !== 'production') {
    add('http://localhost:3000');
    add('http://127.0.0.1:3000');
  }

  const list = [...set].filter(Boolean);
  if (list.length === 0) {
    throw new Error(
      'Set SOCKET_ALLOWED_ORIGINS or BETTER_AUTH_URL for the socket server.',
    );
  }
  return list;
}

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function previewPrefixes(origins: string[]): string[] {
  const fromOrigins = origins.flatMap((origin) => {
    const host = parseUrl(origin)?.hostname;
    return host?.endsWith(VERCEL_SUFFIX)
      ? [host.slice(0, -VERCEL_SUFFIX.length)]
      : [];
  });
  return [
    ...splitList(process.env.SOCKET_PREVIEW_ORIGIN_PREFIX),
    ...fromOrigins,
  ];
}

export function createOriginChecker(origins = getSocketCorsOrigins()) {
  const exact = new Set(origins);
  const prefixes = previewPrefixes(origins);

  return (origin: string | undefined): boolean => {
    if (!origin) return false;
    if (exact.has(origin)) return true;
    const url = parseUrl(origin);
    if (url?.protocol !== 'https:' || !url.hostname.endsWith(VERCEL_SUFFIX)) {
      return false;
    }
    return prefixes.some((prefix) => url.hostname.startsWith(`${prefix}-`)); // preview deploys
  };
}

// — auth-urls.ts: Socket CORS allowlist from env, plus this project's Vercel preview hosts.
