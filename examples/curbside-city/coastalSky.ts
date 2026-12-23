import * as T from 'three/webgpu';
import { CLOUD_PRESETS } from '../../src/webgpu/sky/clouds';
import type { CurbsideMapId } from './livingCity';

// Collapse Cloud Lab's volume to one wind-advected field on the existing sky dome.
// Scale down vertical and horizontal distances together for short city sightlines.
export class StreetClouds {
  readonly shape = new T.Vector4();
  readonly plane = new T.Vector4();
  constructor(private readonly region: CurbsideMapId) {}
  update(dt: number, hour: number, storm: number, windX: number, windZ: number) {
    const sunset = Math.max(0, 1 - Math.min(Math.abs(hour - 6.5), Math.abs(hour - 18.5)) / 2.2);
    const overcast = T.MathUtils.clamp(storm, 0, 1);
    const fair = CLOUD_PRESETS[this.region === 'sterling' ? 'Layered stratus' : 'Fair-weather cumulus'];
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

// A 4 KiB circular height strip. Red and green hold the two shorelines in
// elevation, blue marks chimneys. Leave sightlines out to sea on the islands.
export function skylineStrip(region: CurbsideMapId) {
  const data = new Uint8Array(1024 * 4);
  let seed = 1287;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 1024;) {
    const a = (i * Math.PI) / 512;
    const port = region === 'sterling';
    const district = Math.max(0, Math.cos(3 * a) * 0.6 + Math.sin(7 * a) * 0.25 + 0.5);
    const far = 32 + 58 * district + random() * 42;
    const close = 10 + random() * 31 + 18 * district;
    const width = 4 + Math.floor(random() * 15);
    const chimney = port && random() > 0.61;
    for (let j = 0; j < width && i < 1024; ++j, ++i) {
      const angle = (i * Math.PI) / 512;
      const coast =
        region === 'lowkey'
          ? Math.max(0, Math.cos(angle) * 2 - 1)
          : port
            ? Math.max(0, Math.cos(2 * angle) * 0.85 + 0.36)
            : 1;
      const stack = chimney && j < 2;
      data[4 * i] = Math.round(far * coast);
      data[4 * i + 1] = Math.round((stack ? 142 : close) * coast);
      data[4 * i + 2] = stack && coast > 0.6 ? 255 : 0;
      data[4 * i + 3] = 255;
    }
  }
  const strip = new T.DataTexture(data, 1024, 1);
  strip.wrapS = T.RepeatWrapping;
  strip.magFilter = strip.minFilter = T.LinearFilter;
  strip.needsUpdate = true;
  return strip;
}
