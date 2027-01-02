/** The four places of the tour: where the camera goes, the hour, how much sea there is. */
import type * as THREE from 'three/webgpu';
import type { WaterTypeName } from 'fresnel-engine/experimental';
import { WRECK } from './bay';

export type PlaceId = 'sea' | 'boat' | 'beach' | 'below';
export interface View {
  eye: THREE.Vector3;
  at: THREE.Vector3;
  /** What of the picture's height should stay in view on a tall screen, 0 … 1: 1 widens it fully. */
  wide: number;
}
/** What moves in the bay, for a camera that follows it. */
export interface Movers {
  boat: { x: number; y: number; z: number; yaw: number };
  trawler: { x: number; y: number; z: number };
  heightAt(x: number, z: number): number;
}
export interface Place {
  id: PlaceId;
  label: string;
  says: string;
  hour: number;
  /** 0 calm … 1 storm. */
  sea: number;
  water: WaterTypeName;
  /** How much of the sky is cloud. */
  clouds: number;
  /** How far the eye opens. */
  open: number;
  /** How long the tour stays, s. */
  stay: number;
  /** Where the camera is `t` seconds after arriving. */
  look(t: number, m: Movers, v: View): void;
}

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** One dive: seconds until it starts again. */
export const DIVE = 34;

export const PLACES: readonly Place[] = [
  {
    id: 'sea', label: 'Open sea', says: 'Long swell with short, wind-made waves on top. The trawler rides the same waves you see.', hour: 17.35, sea: 0.5, clouds: 0.46, open: 0.4, water: 'openOcean', stay: 12,
    look(t, { trawler, heightAt }, v) {
      const a = 1.98 + Math.sin(t * 0.06) * 0.3, far = 31 - Math.sin(t * 0.09) * 5, x = trawler.x + Math.sin(a) * far, z = trawler.z + Math.cos(a) * far;
      v.eye.set(x, Math.max(2.3 + Math.sin(t * 0.21) * 0.4, heightAt(x, z) + 1.3), z);
      v.at.set(trawler.x - 2, 3.4, trawler.z + 1);
      v.wide = 0.55;
    },
  },
  {
    id: 'boat', label: 'Boat', says: 'The wake lifts the water behind the boat, and the foam stays where it was made. In calm water, boats, rocks and the jetty mirror on the surface.', hour: 9.4, sea: 0.26, clouds: 0.3, open: 0.42, water: 'openOcean', stay: 13,
    look(t, { boat, heightAt }, v) {
      const a = boat.yaw + Math.PI + 0.62 + Math.sin(t * 0.16) * 0.5, far = 17 + Math.sin(t * 0.13) * 3, x = boat.x + Math.sin(a) * far, z = boat.z + Math.cos(a) * far;
      v.eye.set(x, Math.max(4.4 - Math.sin(t * 0.14) * 1.6, heightAt(x, z) + 1.5), z);
      v.at.set(boat.x + Math.sin(boat.yaw), boat.y + 1.7, boat.z + Math.cos(boat.yaw));
      v.wide = 0.95;
    },
  },
  {
    id: 'beach', label: 'Beach', says: 'Waves turn towards the sand, stand up and break. Shallow water is clear: red light goes first, blue goes furthest.', hour: 11.2, sea: 0.52, clouds: 0.26, open: 0.36, water: 'lagoon', stay: 13,
    look(t, { heightAt }, v) {
      const x = -50 + t * 0.8, z = -13 + t * 0.1;
      v.eye.set(x, Math.max(7.2 - t * 0.1, heightAt(x, z) + 1.6), z);
      v.at.set(x + 52, -0.2, z + 18);
      v.wide = 0.35;
    },
  },
  {
    id: 'below', label: 'Under water', says: 'Half in, half out, then down: the sky shows only through a round window overhead. Drops stay on the lens on the way up.', hour: 12.2, sea: 0.14, clouds: 0.26, open: 0.42, water: 'lagoon', stay: DIVE - 6,
    look(time, { heightAt }, v) {
      const t = time % DIVE, go = smooth(2, 24, t), x = 4 + go * 7.5 + Math.sin(t * 0.2) * 0.6, z = 73 + go * 5.5;
      // At the surface, down to the wreck, and up again.
      const down = smooth(3.5, 9, t) * (1 - smooth(21.5, 26.5, t)), up = smooth(26, 28.5, t) * (1 - smooth(31.5, DIVE, t));
      v.eye.set(x, heightAt(x, z) * (1 - down) + 0.05 - down * 2.75 + up * 1.5, z);
      v.at.set(WRECK.x + Math.sin(t * 0.15) * 1.5 + up * 30, -0.7 - down * 1.4 + smooth(14.5, 19.5, t) * down * 10 + up * 1.1, WRECK.z + 1);
      v.wide = 0.6;
    },
  },
];
