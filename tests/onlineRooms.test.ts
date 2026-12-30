import { describe, expect, it } from 'vitest';
import {
  decodeSignalToken,
  encodeSignalToken,
  generateRoomCode,
  normalizeRoomCode,
} from '../src/experimental/net/rooms';

describe('onlineRooms', () => {
  it('generates unambiguous room codes and normalizes input', () => {
    const code = generateRoomCode(6);
    expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    expect(normalizeRoomCode(' k7-m4 xp ')).toBe('K7M4XP');
  });

  it('round-trips compact copy/paste signal tokens', () => {
    const payload = { type: 'offer', sdp: 'v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\n' };
    const token = encodeSignalToken(payload);
    expect(token).not.toMatch(/[+/=]/);
    expect(decodeSignalToken<typeof payload>(token)).toEqual(payload);
  });
});
