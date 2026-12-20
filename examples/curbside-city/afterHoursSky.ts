/** An azimuth strip shared by the Curbside dome and the clear finish of tagged cars.
 * Generated in sRGB at launch. Wrapping writes keep towers continuous through north. */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { isPart, partKind, PART, CarPartMaterial } from '../../src/assets/carShading';
import { worldLight } from '../../src/kits/urban/index';
import type { N } from './island/ubTsl';

// As in island/sky, use the same TSL graph on both GPU backends.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const {
  atan,
  cameraPosition,
  clamp,
  dot,
  exp,
  float,
  mix,
  normalize,
  normalWorldGeometry,
  positionWorld,
  reflect,
  smoothstep,
  texture,
  vec2,
  vec3,
} = TSL as any;

export function harbourLights(rich: boolean): THREE.DataTexture {
  const width = rich ? 4096 : 2048,
    height = width / 8;
  const pixels = new Uint8Array(width * height * 4);
  let seed = 371;
  const rand = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
  function rect(x: number, y: number, w: number, h: number, c: number) {
    const y0 = Math.max(0, Math.floor(y)),
      y1 = Math.min(height, Math.ceil(y + h));
    const x0 = Math.floor(x),
      x1 = Math.ceil(x + w);
    for (let row = y0; row < y1; row++) {
      for (let col = x0; col < x1; col++) {
        const i = (row * width + (col & (width - 1))) * 4;
        pixels[i] = c >> 16;
        pixels[i + 1] = c >> 8;
        pixels[i + 2] = c;
        pixels[i + 3] = 255;
      }
    }
  }
  const lights = [0x71ddff, 0xffb488, 0xf169aa, 0x9776ff, 0x9dfff1];
  for (let layer = 0; layer < 3; layer++) {
    let x = -5;
    while (x < width) {
      const unit = width / 2048;
      const w = Math.round(unit * (13 + rand() * 18 + layer * 4));
      const cluster = Math.pow(Math.cos((x / width) * Math.PI * 7 + 0.39), 4);
      const h = Math.round(height * (0.11 + rand() * 0.21 + cluster * rand() * 0.48) * (layer === 2 ? 0.66 : 1));
      const body = [0x63416c, 0x352c56, 0x1d2340][layer],
        shade = [0x50365f, 0x2b2649, 0x161a36][layer];
      const accent = lights[Math.floor(rand() * lights.length)];
      const deck = x + Math.floor(w * 0.68);
      rect(x, 0, w, h, body);
      rect(deck, 0, x + w - deck, h, shade);
      if (layer > 0) {
        const spacing = rich ? 5 : 3;
        const pane = rand() < 0.41 ? accent : 0xffc980;
        for (let y = 4; y < h - 2; y += spacing) {
          const lit = rand();
          for (let col = 2; col < w - 2; col += spacing) {
            if (rand() < lit * 0.48) rect(x + col, y, spacing - 1, rich ? 2 : 1, rand() < 0.43 ? pane : 0x655977);
          }
        }
      }
      if (rand() < 0.48) {
        const spire = h + Math.round((6 + rand() * 18) * unit);
        rect(x + w * 0.18, h, w * 0.64, (spire - h) * 0.45, shade);
        rect(x + w * 0.3, h, w * 0.4, (spire - h) * 0.72, shade);
        rect(x + w * 0.52, h, 1, spire - h, body);
        rect(x + w * 0.52, spire, unit, unit, 0xff745a);
        if (layer) rect(x + w * 0.2, h + unit * 2, w * 0.61, unit, accent);
      }
      if (layer > 0 && rand() < 0.5) {
        rect(x, h - 1, w, unit, accent);
        rect(deck, h * 0.29, unit, h * 0.71, accent);
      }
      x += w + Math.floor((rand() * 8 - 2) * unit);
    }
  }
  const tex = new THREE.DataTexture(pixels, width, height);
  tex.name = 'After Hours • harbour panorama';
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function skyline(d: N, atlas: THREE.Texture): N {
  const angle = atan(d.x, d.z)
    .mul(1 / (2 * Math.PI))
    .add(0.5);
  return texture(atlas, vec2(angle, d.y.mul(1.86)));
}

/** A low band of peach light behind the towers and a ribbon of amethyst cirrus. */
export function harbourSky(d: N, clouds: N, base: N, atlas: THREE.Texture): N {
  const up = d.y.max(0);
  const city = skyline(d, atlas).toVar();
  const sun = normalize(vec3(-0.96, 0.32, 0.11));
  const toward = dot(sun, d).max(0);
  const halo = exp(up.sub(0.13).abs().mul(-5)).mul(toward.mul(0.62).add(0.38));
  const blue = mix(vec3(0.125, 0.036, 0.24), vec3(0.007, 0.014, 0.086), smoothstep(0.19, 0.65, up));
  const sky = blue.add(vec3(1.75, 0.305, 0.14).mul(halo)).add(vec3(0.29, 0.081, 0.23).mul(clouds));
  const disc = smoothstep(0.9975, 0.9979, toward).mul(2.7).add(toward.pow(64).mul(0.48));
  const sunset = sky.add(vec3(1, 0.62, 0.29).mul(disc));
  const haze = mix(vec3(0.1, 0.033, 0.16), city.rgb, smoothstep(0, 0.23, up).mul(0.6).add(0.4));
  const col = mix(sunset, haze, city.a);
  return mix(
    base,
    col,
    smoothstep(0.05, 0.45, worldLight.night)
      .mul(smoothstep(0, 0.045, d.y))
      .mul(float(1).sub(smoothstep(0.54, 0.95, up))),
  );
}

/** Single-draw cars share one material. Install once on the actual paint/glass
 * graph, leaving the wear, decal, lamp, tyre, wheel and siren nodes intact. */
export function harbourFinish(root: THREE.Object3D, atlas: THREE.Texture): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !(o.material instanceof CarPartMaterial)) return;
    const mat = o.material;
    if (mat.userData.afterHours) return;
    const n = normalize(normalWorldGeometry);
    const v = normalize(cameraPosition.sub(positionWorld));
    const d = reflect(v.negate(), n);
    const sample = skyline(d, atlas);
    const edge = float(1)
      .sub(clamp(dot(n, v), 0, 1))
      .pow(3);
    const horizon = exp(d.y.sub(0.12).abs().mul(-4.4));
    const wash = mix(vec3(0.03, 0.33, 0.97), vec3(0.83, 0.05, 0.36), d.x.mul(0.5).add(0.5));
    const glass = isPart(partKind(), PART.glass),
      paint = isPart(partKind(), PART.paint);
    const coat = TSL.select(glass, float(0.53), TSL.select(paint, float(0.17), float(0)));
    const live = float(1).sub(smoothstep(0.52, 0.91, mat.roughnessNode));
    const light = wash.mul(horizon.mul(0.63).add(edge)).add(sample.rgb.mul(sample.a).mul(1.7));
    const gloss = light
      .mul(coat)
      .mul(live)
      .mul(worldLight.night)
      .mul(smoothstep(-0.29, 0.06, d.y));
    mat.emissiveNode = vec3(mat.emissiveNode).add(gloss);
    mat.userData.afterHours = true;
    mat.needsUpdate = true;
  });
}

/** Keep the engine's projected road sources. Soften the clipped ends and break
 * the mirror bands into ripples while preserving the projected light colours. */
export function harbourReflections(material: THREE.Material | THREE.Material[], rich: boolean): void {
  if (!(material instanceof THREE.MeshBasicNodeMaterial) || !material.colorNode) return;
  const v = TSL.uv().y;
  const fade = TSL.smoothstep(0, 0.21, v);
  const ripple = rich
    ? TSL.sin(v.mul(87).add(TSL.uv().x.mul(6)))
        .mul(0.18)
        .add(0.9)
    : 1;
  material.colorNode = (material.colorNode as THREE.Node<'vec4'>).mul(TSL.vec4(vec3(fade.mul(ripple)), 1));
  material.forceSinglePass = true;
}
