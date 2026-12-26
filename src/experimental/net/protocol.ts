/** The messages between a {@link ReplicationServer} and a {@link ReplicationClient}, bit by bit. Internal. */
import type { BitReader, BitWriter } from './bits';
import { readComponent, writeComponent, type PackedComponent, type ReplicatedComponent } from './fields';

/** Raised when a message changes shape. */
export const NET_VERSION = 1;
/** The longest message a player may send, bytes. */
export const LONGEST = 400;
/** The most bits of an INPUT before its first input. */
const INPUT_HEAD = 3 + 40 + 1 + 40 + 40 + 4;
/** An input has to fit in one message whatever a player does: better said when the game starts than when somebody types a long text. */
export function checkInput(input: ReplicatedComponent): void {
  const most = Math.ceil((input.codecs.reduce((n, f) => n + f.most, 0) + INPUT_HEAD) / 8);
  if (most > LONGEST) throw new Error(`${input.type.name}: an input may take ${most} bytes, and only ${LONGEST} fit. Give its texts a smaller max.`);
}
export const HELLO = 1, INPUT = 2, BYE = 3, WELCOME = 4, REFUSED = 5, SNAPSHOT = 6;
/** What a player sees now is told as so many ticks before this many after the newest snapshot, in 1/256: never negative, and short however long a server runs. */
export const SEEN = 64;
export const kind = (w: BitWriter, k: number): void => w.bits(k, 3);

/** Why somebody isn't let in, or no longer. */
export type RefusedReason = 'version' | 'full' | 'broken' | 'replaced' | 'removed';
export const REASONS: readonly RefusedReason[] = ['version', 'full', 'broken', 'replaced', 'removed'];

/** What is known of an entity: its replicated components by their place in the game's list. Replaced, never changed. */
export type PackedEntity = readonly (PackedComponent | undefined)[];
/** What one player knows of the world at a tick. */
export type NetView = ReadonlyMap<number, PackedEntity>;

/** What is new about an entity against what the other side knows of it. `before` null: everything. */
export function writeEntity(w: BitWriter, list: readonly ReplicatedComponent[], now: PackedEntity, before: PackedEntity | null): void {
  const other = !before || list.some((_, i) => !now[i] !== !before[i]);
  if (before) w.flag(other);
  if (other) list.forEach((_, i) => w.flag(!!now[i]));
  list.forEach((c, i) => {
    const p = now[i], q = before?.[i];
    if (!p) return;
    if (q) {
      w.flag(p !== q);
      if (p === q) return;
    }
    writeComponent(w, c, p, q ?? null);
  });
}
export function readEntity(r: BitReader, list: readonly ReplicatedComponent[], before: PackedEntity | null): PackedEntity {
  const there = !before || r.flag() ? list.map(() => r.flag()) : list.map((_, i) => !!before[i]);
  return list.map((c, i) => {
    if (!there[i]) return undefined;
    const q = before?.[i];
    return q && !r.flag() ? q : readComponent(r, c, q ?? null);
  });
}
