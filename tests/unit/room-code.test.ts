import { describe, expect, it } from 'vitest';

import { generateRoomCode, parseRoomCodeInput } from '@/lib/room-code';

describe('room codes', () => {
  it('generates unambiguous uppercase codes', () => {
    for (let i = 0; i < 200; i++) {
      expect(generateRoomCode()).toMatch(/^[2-9A-HJKMNP-Z]{6}$/);
    }
  });

  it('accepts typed, spaced and pasted-link input', () => {
    expect(parseRoomCodeInput('abc234')).toBe('ABC234');
    expect(parseRoomCodeInput(' abc 234 ')).toBe('ABC234');
    expect(parseRoomCodeInput('https://curtus.app/room/abc234?x=1')).toBe(
      'ABC234',
    );
  });
});
