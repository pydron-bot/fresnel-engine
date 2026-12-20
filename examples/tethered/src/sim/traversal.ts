// Fixed-tick cover traversal. Only the jump button crosses the wire. The
// ledge, motion and final contact are resolved from the local collision grid.
import { box, clamp, copy, lerp, rayBox, v3, type V3 } from './math.ts';
import { HEIGHT, MOVE, RADIUS, STEP, type Body, type Collider } from './physics.ts';
import { heightAt } from './terrain.ts';

const REACH = 1.55;
const VAULT_RISE = 1.45;
const VAULT_DEPTH = 2.35;
const CLIMB_RISE = 2.35;
const margin = 0.035;
export type Technique = 'vault' | 'mantle';
export interface Traversal {
  kind: Technique;
  from: V3;
  lip: V3;
  over: V3;
  to: V3;
  elapsed: number;
  duration: number;
  dx: number;
  dz: number;
}

function free(col: Collider, a: V3, b: V3) {
  // The complete swept standing hull on each leg. A diagonal may need more
  // clearance at a corner, but even a hairline lintel cannot be skipped.
  if (
    col.overlaps(
      box(
        Math.min(a.x, b.x) - RADIUS,
        Math.min(a.y, b.y),
        Math.min(a.z, b.z) - RADIUS,
        Math.max(a.x, b.x) + RADIUS,
        Math.max(a.y, b.y) + HEIGHT,
        Math.max(a.z, b.z) + RADIUS,
      ),
    )
  )
    return false;
  if (col.terrain) {
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.12));
    for (let i = 1; i <= steps; ++i) {
      const t = i / steps;
      if (heightAt(col.terrain, lerp(a.x, b.x, t), lerp(a.z, b.z, t)) > lerp(a.y, b.y, t) + 1e-5) return false;
    }
  }
  return true;
}

/** Caller sets col.mover for shield gates and supplies a unit travel direction. */
export function planTraversal(col: Collider, pos: V3, dx: number, dz: number): Traversal | null {
  if (!col.ledgeNear(pos, dx, dz, REACH)) return null;
  const reach = RADIUS + REACH;
  const start = v3(pos.x, pos.y + STEP + 0.001, pos.z);
  const direction = v3(dx, 0, dz);
  let block;
  let entry = REACH;
  let incidence = 0;
  for (const b of col.near(
    box(pos.x - reach, pos.y, pos.z - reach, pos.x + reach, pos.y + CLIMB_RISE, pos.z + reach),
  )) {
    const hit = rayBox(start, direction, b, entry);
    if (!hit || hit.t >= entry) continue;
    block = b;
    entry = hit.t;
    incidence = -(hit.normal.x * dx + hit.normal.z * dz);
  }
  if (!block || incidence < 0.62) return null;
  const top = block.max.y;
  const rise = top - pos.y;
  if (rise <= STEP || rise > CLIMB_RISE || block.kind === 'slag') return null;

  const at = (s: number, y: number) => v3(pos.x + s * dx, y, pos.z + s * dz);
  const lip = at(Math.max(0, entry - (RADIUS + margin) / incidence), top);
  if (!free(col, pos, lip)) return null;
  const exit = Math.min(
    dx === 0 ? Infinity : ((dx > 0 ? block.max.x : block.min.x) - pos.x) / dx,
    dz === 0 ? Infinity : ((dz > 0 ? block.max.z : block.min.z) - pos.z) / dz,
  );
  if (rise <= VAULT_RISE && exit - entry <= VAULT_DEPTH) {
    // Keep moving beyond the far edge as the feet descend. Require ground
    // there before committing, so Jump cannot auto-vault into a pit.
    const over = at(exit + (RADIUS + margin) / incidence, top);
    const to = at(exit + (RADIUS + margin) / incidence + 0.74, top);
    const ground = col.groundBelow(to, rise + STEP);
    if (ground !== null && Math.abs(ground - pos.y) <= STEP) {
      to.y = ground;
      if (free(col, lip, over) && free(col, over, to)) {
        return {
          kind: 'vault',
          from: copy(pos),
          lip,
          over,
          to,
          dx,
          dz,
          elapsed: 0,
          duration: 0.31 + (exit - entry) / 9 + rise * 0.05,
        };
      }
    }
  }
  // A wide or tall obstacle needs room for both feet on its upper face.
  const to = at(entry + (RADIUS + 0.13) / incidence, top);
  if (
    to.x - RADIUS < block.min.x ||
    to.x + RADIUS > block.max.x ||
    to.z - RADIUS < block.min.z ||
    to.z + RADIUS > block.max.z ||
    !free(col, lip, to)
  )
    return null;
  return { kind: 'mantle', from: copy(pos), lip, over: to, to, dx, dz, elapsed: 0, duration: 0.28 + rise * 0.16 };
}

const smooth = (x: number) => x * x * (3 - 2 * x);
function sample(a: V3, b: V3, t: number) {
  return v3(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t));
}

/** Returns the ongoing motion, or null on contact or interruption. */
export function stepTraversal(col: Collider, body: Body, move: Traversal, dt: number): Traversal | null {
  const oldT = move.elapsed / move.duration;
  move.elapsed = Math.min(move.elapsed + dt, move.duration);
  const t = clamp(move.elapsed / move.duration, 0, 1);
  const vault = move.kind === 'vault';
  const lift = vault ? 0.31 : 0.64;
  const cross = vault ? 0.72 : 1;
  const next =
    t === 1
      ? copy(move.to)
      : t < lift
        ? sample(move.from, move.lip, smooth(t / lift))
        : t < cross
          ? sample(move.lip, move.over, (t - lift) / (cross - lift))
          : sample(move.over, move.to, smooth((t - cross) / (1 - cross)));
  const { pos, vel } = body;
  body.onGround = false;
  // Geometry can change while already committed, e.g. a closing shield.
  // Split the sweep at the rim so one tick straddling two legs does not
  // mistake the support itself for a newly closed wall.
  let last = pos;
  let blocked = false;
  if (oldT < lift && t >= lift) {
    blocked = !free(col, last, move.lip);
    last = move.lip;
  }
  if (vault && oldT < cross && t >= cross) {
    blocked ||= !free(col, last, move.over);
    last = move.over;
  }
  if (blocked || !free(col, last, next)) {
    vel.x = vel.y = vel.z = 0;
    return null;
  }
  vel.x = (next.x - pos.x) / dt;
  vel.y = (next.y - pos.y) / dt;
  vel.z = (next.z - pos.z) / dt;
  pos.x = next.x;
  pos.y = next.y;
  pos.z = next.z;
  if (t < 1) return move;
  const g = col.groundBelow(pos, 0.03);
  if (g !== null) {
    pos.y = g;
    body.onGround = true;
  }
  const carry = MOVE.run * (vault ? 0.91 : 0.44);
  vel.x = move.dx * carry;
  vel.y = 0;
  vel.z = move.dz * carry;
  return null;
}
