import { redis } from './redis.js';

/** Removes presence keys written by the previous server version. */
export async function removeLegacyRoomKeys(): Promise<number> {
  let removed = 0;
  for (const match of ['room:*:members', 'room:*:videoEnabled']) {
    let cursor = '0';
    do {
      const [next, keys] = await redis.scan(cursor, { match, count: 200 });
      cursor = String(next);
      if (keys.length) removed += await redis.del(...keys);
    } while (cursor !== '0');
  }
  return removed;
}
