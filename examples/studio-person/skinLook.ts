// Adapted from the GPU study at 0fa38001. The portrait keeps a rest
// position per vertex so a turn or a blink cannot move its oil and pore maps.
import { diffuseSkin, facialRelief } from './skinLayers';
import * as T from 'three/webgpu';
import {
  abs,
  attribute,
  cameraPosition,
  clamp,
  cross,
  dot,
  exp,
  float,
  fwidth,
  length,
  max,
  min,
  mix,
  normalView,
  normalWorld,
  normalize,
  positionView,
  positionWorld,
  pow,
  select,
  sign,
  smoothstep,
  texture,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
} from 'three/tsl';
import { getPreIntegratedSssLut } from '../../src/experimental/subsurface/lut';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export type StudioSssMode = 'off' | 'wrap' | 'lut';

export interface StudioSkinOptions {
  /** Initial key light world direction (unit vector toward light). */
  lightDir?: T.Vector3;
  /** Initial key light color. */
  lightColor?: T.ColorRepresentation;
  /** Subsurface mode (`'lut'` default). */
  sssMode?: StudioSssMode;
  /** Micro-relief strength (`0..2`, default `1.0`). */
  relief?: number;
  /** Local relief from the registered forehead and cheek folds on older faces. */
  crease?: number;
  /** Sebum oil sheen strength (`0..2`, default `1.0`). */
  oil?: number;
  /** Phone tier skips screen-space pore normal derivative bump for lower fragment cost. */
  phone?: boolean;
  sculpted?: boolean;
  /** Strength of delighting on Studio's baked-light portrait atlas (`0..1`, default `0.18`). */
  delight?: number;
  /** Overall SSS strength (`0..2`, default `1.0`). */
  sssStrength?: number;
}

export interface StudioSkinHandle {
  readonly material: T.MeshPhysicalNodeMaterial;
  setLight(dir: T.Vector3, color: T.ColorRepresentation): void;
  setSssMode(mode: StudioSssMode): void;
  setSssStrength(v: number): void;
  setRelief(v: number): void;
  setOil(v: number): void;
  setDelight(v: number): void;
  dispose(): void;
}

let cachedCellTex: T.DataTexture | null = null;

function hashCell2(ix: number, iy: number, period: number, seed: number): [number, number, number] {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let a = (Math.imul(x, 1664525) ^ Math.imul(y, 1013904223) ^ Math.imul(seed, 374761393)) >>> 0;
  let b = (Math.imul(y, 2246822519) ^ Math.imul(x, 3266489917) ^ Math.imul(seed + 17, 668265263)) >>> 0;
  a = Math.imul(a ^ (a >>> 15), 2246822519) >>> 0;
  b = Math.imul(b ^ (b >>> 13), 3266489917) >>> 0;
  const c = ((a ^ b) >>> 0) / 4294967296;
  return [(a >>> 8) / 16777216, (b >>> 8) / 16777216, c];
}

/** Seamless `256 × 256` RGBA8 cellular dome & pore tile (~`9 × 9 mm` real skin). Shared singleton. */
function getCellularSkinTile(size = 256): T.DataTexture {
  if (cachedCellTex) return cachedCellTex;
  const data = new Uint8Array(size * size * 4);
  const domePeriodX = 14;
  const domePeriodY = 17;
  const porePeriod = 9;
  const k = 11.5;

  for (let py = 0; py < size; py++) {
    const uy = py / size;
    for (let px = 0; px < size; px++) {
      const ux = px / size;
      const gx = ux * domePeriodX;
      const gy = uy * domePeriodY;
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      const fx = gx - ix;
      const fy = gy - iy;
      let sw = 1e-6;
      let d1 = 9.0;
      let peakHash = 0.5;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const wx = (((ix + dx) % domePeriodX) + domePeriodX) % domePeriodX;
          const wy = (((iy + dy) % domePeriodY) + domePeriodY) % domePeriodY;
          const [rx, ry, rz] = hashCell2(wx, wy, domePeriodX * domePeriodY, 91);
          const vx = dx + 0.14 + 0.72 * rx - fx;
          const vy = dy + 0.14 + 0.72 * ry - fy;
          const d2 = vx * vx + vy * vy;
          sw += Math.exp(-k * (d2 - 0.12 * rz));
          if (d2 < d1) {
            d1 = d2;
            peakHash = rx * 0.5 + rz * 0.5;
          }
        }
      }
      const dome = Math.max(0, Math.min(1, 0.78 + (1.4 * Math.log(sw)) / k));

      const pgx = ux * porePeriod;
      const pgy = uy * porePeriod;
      const pix = Math.floor(pgx);
      const piy = Math.floor(pgy);
      const pfx = pgx - pix;
      const pfy = pgy - piy;
      let pd = 9.0;
      let pr = 0.0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const [rx, ry, rz] = hashCell2(pix + dx, piy + dy, porePeriod, 271);
          const vx = dx + 0.2 + 0.6 * rx - pfx;
          const vy = dy + 0.2 + 0.6 * ry - pfy;
          const dd = vx * vx + vy * vy;
          if (dd < pd) {
            pd = dd;
            pr = rz;
          }
        }
      }
      const poreRad = 0.12 + 0.14 * pr;
      const pit = pr > 0.3 ? Math.exp(-pd / (poreRad * poreRad)) : 0;

      const o = (py * size + px) * 4;
      data[o] = Math.round(dome * 255);
      data[o + 1] = Math.round(Math.min(1, pit) * 255);
      data[o + 2] = Math.round(Math.max(0, Math.min(1, dome * (0.72 + 0.28 * peakHash))) * 255);
      data[o + 3] = 255;
    }
  }
  const tex = new T.DataTexture(data, size, size, T.RGBAFormat);
  tex.colorSpace = T.NoColorSpace;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.wrapS = T.RepeatWrapping;
  tex.wrapT = T.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  cachedCellTex = tex;
  return tex;
}

function sssIndex(mode: StudioSssMode): number {
  return mode === 'off' ? 0 : mode === 'wrap' ? 1 : 2;
}

/**
 * Build a physically lit close-skin material matching Studio woman's exact `portraitSide` UV mapping
 * (`examples/studio-person/head.ts`). Reuses engine Burley curvature LUT + cellular micro-relief.
 */
export function createStudioSkinMaterial(atlas: T.Texture, opts: StudioSkinOptions = {}): StudioSkinHandle {
  const sssLut = getPreIntegratedSssLut();
  const cellTex = getCellularSkinTile(256);
  const phone = Boolean(opts.phone);

  const uLightDir: N = uniform((opts.lightDir ?? new T.Vector3(-1, 1.4, 2.8)).clone().normalize());
  const uLightColor: N = uniform(new T.Color(opts.lightColor ?? 0xfff6ef));
  const uSssMode: N = uniform(sssIndex(opts.sssMode ?? 'lut'));
  const uSssStrength: N = uniform(opts.sssStrength ?? 0.82);
  const uRelief: N = uniform(opts.relief ?? 0.65);
  const uOil: N = uniform(opts.oil ?? 1.0);
  const uDelight: N = uniform(opts.delight ?? 0.18);

  const side = varying(attribute('portraitSide', 'vec3'));
  // Studio local coordinates in millimeters (face center: eye line y=0, nose tip=(0,-37,136), chin=(0,-118,98)).
  const localMm: N = varying(attribute('portraitRest', 'vec3').mul(1000.0));
  const u = abs(localMm.x);
  const ay = localMm.y;
  const az = localMm.z;

  const bell = (dx: N, dy: N, sx: number, sy: number): N =>
    exp(float(dx).div(sx).pow2().add(float(dy).div(sy).pow2()).mul(-0.5));
  const isFront = float(1.0)
    .sub(smoothstep(52.0, 74.0, u))
    .mul(smoothstep(24.0, 78.0, az));

  // Sample Studio's dual-view portrait atlas identically to `head.ts:complexion`.
  const relief = opts.sculpted ? facialRelief() : undefined;
  const rawBase = opts.sculpted ? diffuseSkin(atlas) : mix(texture(atlas, uv()).rgb, texture(atlas, side.xy).rgb, side.z);
  // Gentle delighting compression so baked front-key shadows do not fight strong side/back lights,
  // while keeping freckles, brows, iris rim and lip hue rich and faithful.
  const lum = dot(rawBase, vec3(0.2126, 0.7152, 0.0722));
  const targetLum = pow(max(lum, float(0.002)), mix(float(1.0), float(0.76), uDelight)).mul(
    mix(float(1.0), float(0.92), uDelight),
  );
  const albedo: N = clamp(rawBase.mul(targetLum.div(max(lum, float(0.004)))), vec3(0.0), vec3(1.0)).toVar();

  // Anatomical zones in Studio mm (eyes y≈0, nose tip y≈-37, lips y≈-73, chin y≈-118, forehead y≈+48).
  const lipMask = bell(u, ay.add(73.0), 19.0, 8.2).mul(isFront).clamp(0.0, 1.0);
  const noseMask = bell(u, ay.add(37.0), 11.0, 9.0).mul(isFront);
  const oilZone = clamp(
    bell(u, ay.sub(44.0), 22.0, 12.0)
      .mul(0.24)
      .add(bell(u, ay.add(16.0), 6.0, 22.0).mul(0.78))
      .add(noseMask.mul(0.82))
      .add(bell(u.sub(36.0), ay.add(18.0), 14.0, 9.0).mul(0.58))
      .mul(isFront)
      .mul(uOil),
    0.0,
    1.0,
  );
  const poreZone = clamp(
    noseMask
      .mul(0.95)
      .add(bell(u.sub(25.0), ay.add(22.0), 16.0, 12.0).mul(0.65))
      .add(bell(u, ay.add(96.0), 14.0, 9.0).mul(0.28))
      .add(bell(u, ay.sub(42.0), 24.0, 14.0).mul(0.22))
      .mul(isFront)
      .mul(float(1.0).sub(lipMask)),
    0.02,
    1.0,
  );
  // Protect brow/eye region from pore noise so brows stay silky and eyes stay crisp.
  const eyeProtect = float(1.0).sub(bell(u.sub(32.0), ay.sub(4.0), 19.0, 12.0).mul(0.92).mul(isFront));

  // Real-mm triplanar cellular dome & pore tile (zero UV seams, zero swimming during blinks/smiles!).
  const tileMm = float(9.5);
  const nAbs = abs(normalize(normalWorld));
  const triW = pow(nAbs, vec3(3.0));
  const triSum = max(triW.x.add(triW.y).add(triW.z), float(1e-4));
  const cXY = texture(cellTex, localMm.xy.div(tileMm)).rgb;
  const cZY = texture(cellTex, localMm.zy.div(tileMm)).rgb;
  const cXZ = texture(cellTex, localMm.xz.div(tileMm)).rgb;
  const cellMix = cXY.mul(triW.z).add(cZY.mul(triW.x)).add(cXZ.mul(triW.y)).div(triSum);

  const mmFootprint = fwidth(localMm.x).add(fwidth(localMm.y)).add(fwidth(localMm.z));
  const detailFade = float(1.0).sub(smoothstep(0.65, 2.8, mmFootprint));
  const poreUnresolved = float(1.0).sub(detailFade);
  const porePit: N = cellMix.g.mul(poreZone).mul(eyeProtect).mul(detailFade).toVar();
  const cellDome: N = cellMix.r.sub(0.5).mul(0.22).mul(eyeProtect).mul(detailFade);
  const cells = cellDome.sub(porePit.mul(0.85)).mul(uRelief);
  const folds = opts.crease
    ? clamp(float(0.34).sub(lum), 0, 0.18).mul(eyeProtect).mul(lipMask.oneMinus()).mul(opts.crease)
    : null;
  const cellHeight: N = (folds ? cells.sub(folds) : cells).toVar();

  // Velvety skin roughness + variance handover from unresolved pores (prevents plastic/wax look at distance!).
  const handoverRough = poreUnresolved.mul(poreZone.mul(0.16).add(0.05));
  const skinRough = clamp(
    float(0.68)
      .sub(oilZone.mul(0.2))
      .sub(lipMask.mul(0.18))
      .sub(cellMix.b.mul(detailFade).mul(0.04))
      .add(porePit.mul(0.1))
      .add(handoverRough),
    0.42,
    0.88,
  );
  const clearcoat = clamp(oilZone.mul(0.065).add(lipMask.mul(0.14)), 0.0, 0.22);
  const clearcoatRough = clamp(mix(0.46, 0.3, lipMask).sub(oilZone.mul(0.05)), 0.24, 0.62);

  // Subtle screen-space derivative micro-normal bump (skipped on Phone for speed).
  const material = new T.MeshPhysicalNodeMaterial({ side: T.DoubleSide });
  material.name = 'studio-close-skin';
  material.side = T.DoubleSide;
  material.colorNode = albedo.mul(float(1.0).sub(porePit.mul(0.09)));
  if (relief) {
    material.aoNode = relief.shade;
    material.normalNode = relief.normal;
  }
  material.roughnessNode = folds ? skinRough.add(folds.mul(0.25)).min(0.95) : skinRough;
  material.metalnessNode = float(0.0);
  material.ior = 1.44;
  material.clearcoatNode = clearcoat;
  material.clearcoatRoughnessNode = clearcoatRough;

  if (!phone) {
    const dx: N = positionView.dFdx();
    const dy: N = positionView.dFdy();
    const r1 = cross(dy, normalView);
    const r2 = cross(normalView, dx);
    const det = dot(dx, r1).toVar();
    const slope = r1.mul(cellHeight.dFdx()).add(r2.mul(cellHeight.dFdy())).mul(sign(det));
    const most = abs(det).add(1e-10);
    const rawTilt = slope.div(most).mul(0.00018);
    const tiltLen = length(rawTilt);
    const clampedTilt = rawTilt.div(max(tiltLen, float(1.0))).mul(min(tiltLen, float(0.24)));
    material.normalNode = normalize((relief?.normal ?? normalView).sub(clampedTilt));
  }

  // Pre-integrated Burley subsurface curvature terminator + backlit thin-slab red glow + vellus peach fuzz.
  const Nn = normalize(normalWorld);
  const V = normalize(cameraPosition.sub(positionWorld));
  const L = normalize(uLightDir);
  const ndl = dot(Nn, L);
  const ndv = clamp(dot(Nn, V), 0.0, 1.0);
  const mfpW = vec3(0.75, 0.26, 0.14); // human skin RGB mean-free-path ratio [12, 4.1, 2.2] mm / 16

  // Mode 1: cheap wrap diffuse band
  const wrapBand = clamp(clamp(ndl.add(0.46).div(1.46), 0.0, 1.0).sub(max(ndl, 0.0)), 0.0, 1.0);
  const wrapSss = mfpW.mul(wrapBand).mul(albedo).mul(0.55);

  // Mode 2: Burley curvature LUT using smooth analytical facial curvature (avoids `fwidth(Nn)` mesh-station streaks!)
  const cheekCurv = bell(u.sub(36.0), ay.add(22.0), 20.0, 14.0).mul(0.22);
  const noseCurv = bell(u, ay.add(37.0), 12.0, 11.0).mul(0.48);
  const lipCurv = lipMask.mul(0.42);
  const browCurv = bell(u.sub(26.0), ay.sub(18.0), 18.0, 8.0).mul(0.18);
  const earCurv = smoothstep(54.0, 74.0, u)
    .mul(float(1.0).sub(smoothstep(48.0, 86.0, abs(az.sub(16.0)))))
    .mul(0.55);
  const curv = clamp(
    float(0.18)
      .add(cheekCurv)
      .add(noseCurv)
      .add(lipCurv)
      .add(browCurv)
      .add(earCurv)
      .mul(isFront.mul(0.75).add(0.25)),
    0.14,
    0.88,
  );
  const lutCol = texture(sssLut, vec2(clamp(ndl.mul(0.5).add(0.5), 0.01, 0.99), curv)).rgb.div(2.6);
  const lutSss = lutCol.mul(mfpW).mul(albedo).mul(0.62);

  // Anatomical thinness approximation (edges/ears/nose wings glow warmer than central skull!).
  const noseThin = bell(u, ay.add(39.0), 13.0, 10.0).mul(isFront).mul(0.52);
  const earThin = smoothstep(54.0, 74.0, u)
    .mul(float(1.0).sub(smoothstep(48.0, 86.0, abs(az.sub(16.0)))))
    .mul(0.88);
  const rimThin = pow(max(float(1.0).sub(ndv), float(0.0001)), 2.4).mul(0.26);
  const thinness = clamp(noseThin.add(earThin).add(rimThin), 0.0, 1.0);

  const backDot = pow(max(dot(V, L.negate()), float(0.0001)), 2.8);
  const wrapBack = smoothstep(-0.32, 0.85, ndl.negate());
  const transSss = mfpW
    .mul(pow(max(thinness, float(0.04)), 1.55))
    .mul(
      backDot.mul(1.05).add(
        pow(max(float(1.0).sub(ndv), float(0.0001)), 2.4)
          .mul(0.2)
          .mul(wrapBack),
      ),
    )
    .mul(albedo.mul(0.65).add(vec3(0.35)))
    .mul(0.42);

  // Subtle backlit vellus peach-fuzz along cheeks & jawline (invisible head-on, alive in rim/back light!).
  const vellusZone = smoothstep(18.0, 42.0, u)
    .mul(smoothstep(-110.0, -76.0, ay))
    .mul(float(1.0).sub(smoothstep(8.0, 30.0, ay)))
    .mul(isFront)
    .mul(float(1.0).sub(lipMask));
  const fuzz = pow(max(float(1.0).sub(ndv), float(0.0001)), 3.0)
    .mul(pow(max(dot(V, L.negate()), float(0.0001)), 1.5))
    .mul(smoothstep(-0.18, 0.68, ndl.negate()))
    .mul(vellusZone)
    .mul(0.2);

  const sssTerm = select(
    uSssMode.lessThan(0.5),
    vec3(0.0),
    select(uSssMode.lessThan(1.5), wrapSss, lutSss.add(transSss).add(fuzz)),
  );
  material.emissiveNode = clamp(uLightColor.mul(sssTerm).mul(uSssStrength), vec3(0.0), vec3(0.65));

  return {
    material,
    setLight(dir, color) {
      uLightDir.value.copy(dir).normalize();
      uLightColor.value.set(color);
    },
    setSssMode(mode) {
      uSssMode.value = sssIndex(mode);
    },
    setSssStrength(v) {
      uSssStrength.value = v;
    },
    setRelief(v) {
      uRelief.value = v;
    },
    setOil(v) {
      uOil.value = v;
    },
    setDelight(v) {
      uDelight.value = v;
    },
    dispose() {
      material.dispose();
    },
  };
}
