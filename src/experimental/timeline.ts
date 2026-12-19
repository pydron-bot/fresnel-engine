import { decodeScene, type SceneDocument } from './scene';
export interface WeatherState {
  seed: number;
  tick: number;
  rain: number;
  wetness: number;
}
/** Fixed 60 Hz timeline. One new rain intensity per simulated minute. */
export function stepWeather(s: WeatherState): WeatherState {
  const change = s.tick % 3600 === 0;
  const seed = change ? (Math.imul(s.seed, 1664525) + 1013904223) >>> 0 : s.seed;
  const rain = change ? Math.max(0, seed / 2 ** 31 - 1) : s.rain;
  return { tick: s.tick + 1, seed, rain, wetness: Math.min(1, Math.max(0, s.wetness + (rain - 0.1) / 3600)) };
}
/** Complete visible-set snapshots. Absence implies despawn. One receiver per session. */
export class SceneReplica {
  private tick = -1;
  private current: SceneDocument = { version: 1, nodes: [] };
  receive(tick: number, payload: string) {
    if (!Number.isSafeInteger(tick) || tick <= this.tick) return false;
    const next = decodeScene(payload);
    this.current = next;
    this.tick = tick;
    return true;
  }
  read() {
    return structuredClone(this.current);
  }
}
