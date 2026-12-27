import type { GameMap } from './map.ts';

/** File identity for the room handshake. Ignore whitespace and object key order, never round positions. */
export function arenaChecksum(map: GameMap): string {
  const canonical = JSON.stringify(map, (_key, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, value[key]]),
    );
  });
  const bytes = new TextEncoder().encode(canonical);
  let sum = 0xffffffff;
  for (const byte of bytes) {
    sum ^= byte;
    for (let i = 0; i < 8; i++) sum = (sum >>> 1) ^ (sum & 1 ? 0xedb88320 : 0);
  }
  return ((sum ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}
