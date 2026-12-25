import * as T from 'three/webgpu';
import { CLOUD_PRESETS } from '../../src/webgpu/sky/clouds';
import { placeFor, type CurbsideMapId } from './places/index';

// Collapse Cloud Lab's volume to one wind-advected field on the existing sky dome.
// Scale down vertical and horizontal distances together for short city sightlines.
export class StreetClouds {
  readonly shape = new T.Vector4();
  readonly plane = new T.Vector4();
  private readonly fair;
  constructor(region: CurbsideMapId) {
    this.fair = CLOUD_PRESETS[placeFor(region).look.sky.clouds];
  }
  update(dt: number, hour: number, storm: number, windX: number, windZ: number) {
    const sunset = Math.max(0, 1 - Math.min(Math.abs(hour - 6.5), Math.abs(hour - 18.5)) / 2.2);
    const overcast = T.MathUtils.clamp(storm, 0, 1);
    const { fair } = this;
    const warm = CLOUD_PRESETS['Dramatic sunset'];
    const dark = CLOUD_PRESETS['Towering thunderheads'];
    const value = (key: keyof typeof fair) =>
      T.MathUtils.lerp(T.MathUtils.lerp(fair[key], warm[key], sunset), dark[key], overcast);
    const h = value('cloudAltitude') * 0.1;
    this.shape.set(
      0.87 - value('cloudCoverage') * 0.62,
      value('cloudDensity'),
      value('cloudSilver'),
      value('cloudType'),
    );
    this.plane.x -= dt * windX;
    this.plane.y -= dt * windZ;
    this.plane.z = h;
    this.plane.w = 2.05 / h;
  }
}

// A 8 KiB circular height strip (2048x1, crisp NearestFilter towers + bridge spires).
// Red and green hold the two shorelines in elevation, blue marks chimneys & tower beacons.
// A place leaves its sightlines out to sea.
export function skylineStrip(region: CurbsideMapId) {
  const { coast: standing, chimneys = false } = placeFor(region).look.sky.skyline!;
  const widthPx = 2048;
  const data = new Uint8Array(widthPx * 4);
  let seed = 1287;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < widthPx;) {
    const a = (i * Math.PI) / (widthPx * 0.5);
    const district = Math.max(0, Math.cos(3 * a) * 0.6 + Math.sin(7 * a) * 0.25 + 0.5);
    const far = 44 + 78 * district + random() * 54;
    const close = 16 + random() * 42 + 28 * district;
    const width = 6 + Math.floor(random() * 24);
    const spire = random() > 0.88 && district > 0.45;
    const chimney = chimneys && random() > 0.61;
    for (let j = 0; j < width && i < widthPx; ++j, ++i) {
      const angle = (i * Math.PI) / (widthPx * 0.5);
      const coast = standing(angle);
      const stack = chimney && j < 3;
      const needle = spire && j >= Math.floor(width * 0.4) && j <= Math.floor(width * 0.55);
      data[4 * i] = Math.round((needle ? far * 1.24 : far) * coast);
      data[4 * i + 1] = Math.round((stack ? 156 : close) * coast);
      data[4 * i + 2] = (stack || needle) && coast > 0.55 ? 255 : 0;
      data[4 * i + 3] = 255;
    }
  }
  const strip = new T.DataTexture(data, widthPx, 1);
  strip.wrapS = T.RepeatWrapping;
  // Crisp rectangular tower silhouettes (LinearFilter previously turned narrow towers into hazy pyramids).
  strip.magFilter = strip.minFilter = T.NearestFilter;
  strip.needsUpdate = true;
  return strip;
}
