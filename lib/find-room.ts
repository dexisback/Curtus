import { prisma } from '@/lib/db';

const CODE_PATTERN = /^[A-Za-z0-9]{1,12}$/;

/**
 * Returns the stored code for what the user typed. Exact match first, then
 * ignoring case, as long as only one room matches (older codes are mixed case).
 */
export async function resolveRoomCode(input: string): Promise<string | null> {
  const code = input.trim();
  if (!CODE_PATTERN.test(code)) return null;

  const exact = await prisma.room.findUnique({
    where: { code },
    select: { code: true },
  });
  if (exact) return exact.code;

  const matches = await prisma.room.findMany({
    where: { code: { equals: code, mode: 'insensitive' } },
    select: { code: true },
    take: 2,
  });
  return matches.length === 1 ? matches[0].code : null;
}
