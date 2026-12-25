/**
 * 1:1 port of Original Curbside's `world/graphSignals.ts` + `render/island/signalGlows.ts`:
 * - Traffic light phase clock per signalled junction (`GREEN_SECONDS = 11`, `AMBER_SECONDS = 3`,
 *   `ALL_RED_SECONDS = 1.5`, per-node offset `((n * 7.31) % 1) * CYCLE`).
 * - Glowing red / amber / green traffic-light lenses at night (and day) emitted directly into the
 *   shared `GlowSprites` batch (**0 extra draw calls**):
 *   1. Front lens facing approaching traffic (`SIGNAL_LENS_Y = [5.78, 5.5, 5.22]`).
 *   2. Top disc at `y = 6.05` for the overhead camera.
 *   3. Subtle coloured pool on the road (`y = 0.08`, radius `5 m`) when `night > 0.05`.
 */
import { GLOW, type GlowSprites } from '../../../src/index';
import type { Pose, RoadGraph } from './roadGraph';

export type SignalLight = 'green' | 'amber' | 'red';

export const GREEN_SECONDS = 11;
export const AMBER_SECONDS = 3;
export const ALL_RED_SECONDS = 1.5;
const HALF = GREEN_SECONDS + AMBER_SECONDS + ALL_RED_SECONDS;
const CYCLE = HALF * 2;

/** Span-wire signal head back from stop line (m) and lens heights (red, amber, green), m. */
export const SIGNAL_HEAD_BACK = 1;
export const SIGNAL_LENS_Y = [5.78, 5.5, 5.22] as const;

export const SIGNAL_LENS_COLOURS = {
  red: [1.6, 0.12, 0.08],
  amber: [1.5, 0.75, 0.05],
  green: [0.1, 1.3, 0.55],
} as const;

export interface SignalViewRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface SignalHeadPose {
  lane: number;
  x: number;
  z: number;
  fx: number;
  fz: number;
  heading: number;
}

const TMP_POSE: Pose = { x: 0, z: 0, tx: 0, tz: 1 };

/** 1:1 port of Original Curbside `signalHead(g, lane, out)` (`world/islandDressing.ts:49-53`). */
export function signalHead(g: RoadGraph, lane: number, out: Pose): number {
  const width = g.edges[lane >> 1].width;
  g.lanePose(lane, g.laneEnd(lane) - SIGNAL_HEAD_BACK, width / 4, out);
  return Math.atan2(-out.tx, -out.tz);
}

/** 1:1 port of Original Curbside `GraphSignals` (`world/graphSignals.ts:22-113`). */
export class GraphSignals {
  time = 0;
  private readonly group: Int8Array;
  private readonly offset: Float32Array;

  constructor(private readonly graph: RoadGraph) {
    this.group = new Int8Array(graph.edges.length * 2).fill(-1);
    this.offset = new Float32Array(graph.nodes.length);
    for (let n = 0; n < graph.nodes.length; n++) {
      const N = graph.nodes[n];
      if (!N.signal || N.edges.length < 3) continue;
      this.offset[n] = ((n * 7.31) % 1) * CYCLE;
      let ax = 0;
      let az = 0;
      for (const e of N.edges) {
        const E = graph.edges[e];
        const lane = E.b === n ? e * 2 : e * 2 + 1;
        if (!graph.drivable(lane)) continue;
        graph.lanePose(lane, graph.laneLength(lane), 0, TMP_POSE);
        if (ax === 0 && az === 0) {
          ax = TMP_POSE.tx;
          az = TMP_POSE.tz;
        }
        this.group[lane] = Math.abs(TMP_POSE.tx * ax + TMP_POSE.tz * az) > 0.6 ? 0 : 1;
      }
    }
  }

  step(dt: number): void {
    this.time += dt;
  }

  signalled(lane: number): boolean {
    return this.group[lane] >= 0;
  }

  light(lane: number): SignalLight | null {
    const g = this.group[lane];
    if (g < 0) return null;
    const node = this.graph.laneTo(lane);
    let t = (this.time + this.offset[node] + (g === 1 ? HALF : 0)) % CYCLE;
    if (t < 0) t += CYCLE;
    if (t < GREEN_SECONDS) return 'green';
    if (t < GREEN_SECONDS + AMBER_SECONDS) return 'amber';
    return 'red';
  }

  walkLeft(lane: number): number {
    const g = this.group[lane];
    if (g < 0) return -1;
    const node = this.graph.laneTo(lane);
    let t = (this.time + this.offset[node] + (g === 1 ? 0 : HALF)) % CYCLE;
    if (t < 0) t += CYCLE;
    return t < GREEN_SECONDS ? GREEN_SECONDS - t : 0;
  }
}

/** Collect every signalled lane's head pose on `g` (`render/island/signalGlows.ts:22-28`). */
export function collectSignalHeads(g: RoadGraph, signals: GraphSignals): SignalHeadPose[] {
  const heads: SignalHeadPose[] = [];
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  for (let lane = 0; lane < g.edges.length * 2; lane++) {
    if (!signals.signalled(lane)) continue;
    const heading = signalHead(g, lane, P);
    heads.push({
      lane,
      x: P.x,
      z: P.z,
      fx: Math.sin(heading),
      fz: Math.cos(heading),
      heading,
    });
  }
  return heads;
}

/**
 * 1:1 port of Original Curbside `signalGlows(g, signals)` (`render/island/signalGlows.ts:21-44`).
 * Call once per frame before `glows.flush()`, passing the current `night` factor (`0..1`) and view rect.
 * Adds **0 extra draw calls** (uses the existing `GlowSprites` instanced batch).
 */
export function createSignalGlows(
  g: RoadGraph,
  signals: GraphSignals,
): {
  readonly heads: readonly SignalHeadPose[];
  emit(glows: GlowSprites, view: SignalViewRect, night: number, hasPower?: (x: number, z: number) => boolean): number;
} {
  const heads = collectSignalHeads(g, signals);
  return {
    heads,
    emit(glows: GlowSprites, view: SignalViewRect, night: number, hasPower?: (x: number, z: number) => boolean): number {
      const lit = 0.8 + 0.4 * night;
      let emitted = 0;
      for (const h of heads) {
        if (h.x < view.minX - 6 || h.x > view.maxX + 6 || h.z < view.minZ - 6 || h.z > view.maxZ + 6) continue;
        if (hasPower && !hasPower(h.x, h.z)) continue;
        const light = signals.light(h.lane);
        if (!light) continue;
        const [r, gg, b] = SIGNAL_LENS_COLOURS[light];
        const y = SIGNAL_LENS_Y[light === 'red' ? 0 : light === 'amber' ? 1 : 2];
        glows.addFlat(h.x + h.fx * 0.3, y, h.z + h.fz * 0.3, h.heading, 0.9, 0.9, r * lit * 1.3, gg * lit * 1.3, b * lit * 1.3, GLOW.disc);
        glows.addFlat(h.x, 6.05, h.z, 0, 0.8, 0.8, r * lit, gg * lit, b * lit, GLOW.disc);
        emitted += 2;
        if (night > 0.05) {
          glows.addFlat(h.x + h.fx * 2, 0.08, h.z + h.fz * 2, 0, 5, 5, r * night * 0.25, gg * night * 0.25, b * night * 0.25, GLOW.disc);
          emitted += 1;
        }
      }
      return emitted;
    },
  };
}
