// Unambiguous chars, uppercase only (no 0/O/1/I/L)
const CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function generateRoomCode(length = 6): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CHARS[Math.floor(Math.random() * CHARS.length)];
  }
  return code;
}

/** Pulls a room code out of typed or pasted text, including full invite links. */
export function parseRoomCodeInput(input: string): string {
  const fromLink = input.match(/\/room\/([A-Za-z0-9]+)/);
  return (fromLink?.[1] ?? input)
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 12)
    .toUpperCase();
}

// — room-code.ts: Random room codes from an unambiguous character set.
