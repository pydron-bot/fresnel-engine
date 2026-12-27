/**
 * Palmera's one material: what a surface is made of comes from its colour's alpha (`mesher.ts` FINISH), and a wall's
 * windows, the rooms behind them and who is still up from its `aFace`. Pastel plaster, chrome, neon that burns at
 * night and goes out with the power, pools, tiles, canvas.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { allAtOnce, type Steps } from '../../../src/core/steps';
import { addWorldLight, powerAt, worldLight } from '../../../src/kits/urban/index';
import { NO_CUT, setShadowCut } from '../../../src/webgpu/core/shadowCut';
import {
  type BakedLightUniforms,
  type BakedProbeGridData,
  createBakedProbeIrradianceNode,
} from '../../../src/webgpu/lighting/bakedLight';
import { islandEnv, ubCloudShade, ubHash, ubNoise, type N } from '../island/ubTsl';
import { ACCENTS, AT_ONCE, FINISH, WINDOWS, type Finish, type Mesher } from './mesher';

/** Optional baked-light binding for Palmera's 15 spans (`?bakedLight=1` only — zero change when unset). */
export interface PalmeraBakedLightBinding {
  uniforms: BakedLightUniforms;
  grids: { grid: BakedProbeGridData; tex: THREE.DataTexture }[];
}
let palmeraBakedLight: PalmeraBakedLightBinding | null = null;
export function setPalmeraBakedLight(binding: PalmeraBakedLightBinding | null): void {
  palmeraBakedLight = binding;
}

/** `walls`: it has windows (`aFace`). `afloat`: it rides the water (`aBerth`: its middle, how long it is, its own time). `chase`: its lights run round (m from its middle). */
export interface ResortLook { walls?: boolean; afloat?: boolean; chase?: boolean }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { abs, atan, attribute, cameraPosition, clamp, dot, float, floor, Fn, fract, fwidth, If, length, max, min, mix, mod, normalize, normalWorldGeometry, positionGeometry, positionWorld, pow, property, select, sign, sin, smoothstep, step, varying, vec2, vec3, vec4 } = TSL as any;

/** How deep a room is, and how high a storey, m. */
const DEEP = 4.2, HIGH = 3.4;

export function resortMaterial(phone: boolean, { walls = false, afloat = false, chase = false }: ResortLook = {}): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial();
  m.name = `palmera-resort${walls ? '-walls' : ''}${afloat ? '-afloat' : ''}${chase ? '-chase' : ''}`;
  const paint: N = varying(attribute('color', 'vec4'), 'vResortPaint'), face: N = walls ? varying(attribute('aFace', 'vec4'), 'vResortFace') : null;
  const kind = floor(paint.a.mul(255).add(0.5));
  const is = (f: Finish): N => step(abs(kind.sub(FINISH[f])), 8.9);
  const glow = property('vec3', 'resortGlow'), smooth = property('float', 'resortSmooth');
  const time = worldLight.time, night = worldLight.night;
  m.colorNode = Fn(() => {
    const p = positionWorld, w = p.xz.toVar(), nrm = normalize(normalWorldGeometry).toVar();
    const c = pow(paint.rgb, vec3(2.2)).toVar();
    glow.assign(vec3(0));
    smooth.assign(0.12);
    const eye = cameraPosition.sub(p).toVar(), far = length(eye).toVar(), v = eye.div(far).toVar();
    const graze = pow(float(1).sub(max(dot(nrm, v), 0)), 4).toVar();
    const sky = worldLight.skyTint.mul(graze.mul(0.8).add(0.12)).mul(float(1).sub(night.mul(0.9))).toVar();
    // Where on the wall: metres along and up, for what weathers it.
    const run = p.x.mul(nrm.z).sub(p.z.mul(nrm.x)).toVar();
    If(is('wall').add(is('plaster')).greaterThan(0.5), () => {
      const near = smoothstep(60, 12, far);
      c.mulAssign(ubNoise(vec2(run.mul(0.35), p.y.mul(0.13))).mul(0.12).add(0.93).add(ubNoise(vec2(run.mul(9), p.y.mul(9))).sub(0.5).mul(0.07).mul(near)));
    });
    // How much wall a pixel covers, m: outside the branch, where neighbouring pixels all have one to compare.
    const px = (walls ? clamp(max(fwidth(face.x).mul(face.w), fwidth(face.y).mul(HIGH)), 0.004, 0.6) : float(0)).toVar();
    if (walls) If(is('wall').greaterThan(0.5), () => {
      const code = floor(face.z.add(0.5)).toVar(), seed = mod(code, 256).toVar(), style = floor(mod(code, 2048).div(256)).toVar();
      const cell = vec2(floor(face.x), floor(face.y)).toVar(), f = vec2(fract(face.x), fract(face.y)).toVar(), bay = face.w.toVar();
      const S = (k: number): N => step(abs(style.sub(k)), 0.4);
      // The opening's middle and half size, in shares of the bay and the storey.
      const mid = vec2(0.5, S(WINDOWS.ribbon).mul(0.54).add(S(WINDOWS.pair).mul(0.535)).add(S(WINDOWS.french).mul(0.42)).add(S(WINDOWS.curtain).mul(0.49)).add(S(WINDOWS.shop).mul(0.41)).add(S(WINDOWS.port).mul(0.55)).add(S(WINDOWS.slit).mul(0.5))).toVar();
      const half = vec2(
        S(WINDOWS.ribbon).mul(0.485).add(S(WINDOWS.pair).mul(0.31)).add(S(WINDOWS.french).mul(0.35)).add(S(WINDOWS.curtain).mul(0.48)).add(S(WINDOWS.shop).mul(0.46)).add(S(WINDOWS.slit).mul(0.16)).add(S(WINDOWS.port).mul(float(0.62).div(bay))),
        S(WINDOWS.ribbon).mul(0.26).add(S(WINDOWS.pair).mul(0.285)).add(S(WINDOWS.french).mul(0.38)).add(S(WINDOWS.curtain).mul(0.45)).add(S(WINDOWS.shop).mul(0.33)).add(S(WINDOWS.slit).mul(0.36)).add(S(WINDOWS.port).mul(0.62 / HIGH)),
      ).toVar();
      const q = f.sub(mid).mul(vec2(bay, HIGH)).toVar(), size = half.mul(vec2(bay, HIGH)).toVar();
      const round = length(q).sub(0.62), square = max(abs(q.x).sub(size.x), abs(q.y).sub(size.y));
      const out = mix(square, round, S(WINDOWS.port)).toVar();
      const has = step(0.001, size.x).mul(step(face.y, 0).add(float(1).sub(S(WINDOWS.shop)))).clamp(0, 1).toVar();
      const inside = smoothstep(px, px.negate(), out).mul(has).toVar();
      const frame = smoothstep(float(0.16).add(px), float(0.16).sub(px), out).mul(has).toVar();
      c.assign(mix(c, vec3(0.86, 0.82, 0.75), frame.mul(0.85)));
      // Under a sill the rain has run.
      c.mulAssign(float(1).sub(smoothstep(0.5, 0, out).mul(step(q.y, size.y.negate())).mul(has).mul(0.1)));
      If(inside.greaterThan(0.002), () => {
        const own = ubHash(cell.add(vec2(seed.mul(17), seed.mul(3)))).toVar(), other = fract(own.mul(57.3)).toVar();
        const shop = S(WINDOWS.shop).toVar();
        // Who is in: shops until late, a room by its own bedtime.
        const share = mix(float(0.5), 0.93, max(shop, S(WINDOWS.curtain).mul(0.35))), late = step(worldLight.late.mul(mix(float(0.75), 0.25, shop)), other);
        const lit = step(own, share).mul(late).mul(night).toVar();
        const warm = mix(vec3(1, 0.62, 0.3), mix(vec3(1, 0.78, 0.52), vec3(0.62, 0.8, 1), step(0.86, other)), step(0.45, other)).toVar();
        const room = vec3(0).toVar(), dim = float(1).toVar();
        const wallpaper = mix(vec3(0.5, 0.42, 0.36), pow(paint.rgb, vec3(2.2)), 0.35).mul(other.mul(0.5).add(0.6)).toVar();
        if (phone) {
          // A soft light from the ceiling, a dark line of furniture.
          dim.assign(smoothstep(-0.9, 1.1, q.y).mul(0.75).add(0.3));
          const piece = ubHash(vec2(floor(q.x.mul(1.3).add(own.mul(9))), own.mul(61)));
          room.assign(wallpaper.mul(step(q.y, piece.mul(0.7).sub(size.y)).mul(-0.6).add(1)));
          // A curtain to one side or the other, drawn across in some.
          const drawn = mix(float(0.16), 0.7, step(0.74, fract(own.mul(91)))).mul(float(1).sub(shop));
          room.assign(mix(room, vec3(0.62, 0.5, 0.42), smoothstep(px.negate(), px, q.x.mul(sign(own.sub(0.3))).add(size.x).negate().add(size.x.mul(2).mul(drawn)))));
        } else {
          // The room behind it: follow the look in to the wall, the floor or the ceiling it meets.
          const tangent = vec3(nrm.z, 0, nrm.x.negate());
          const into = vec3(dot(v, tangent).negate(), v.y.negate(), max(dot(v, nrm), 0.06)).toVar();
          const at = vec2(f.x.mul(bay), f.y.mul(HIGH)).toVar();
          const slope = (d: N): N => select(abs(d).lessThan(1e-3), 1e-3, d);
          const toSide = step(0, into.x).mul(bay).sub(at.x).div(slope(into.x)).abs().toVar();
          const toFlat = step(0, into.y).mul(HIGH).sub(at.y).div(slope(into.y)).abs().toVar();
          const toBack = float(DEEP).div(into.z).toVar();
          const reach = min(toSide, min(toFlat, toBack)).toVar(), hit = vec3(at.x.add(into.x.mul(reach)), at.y.add(into.y.mul(reach)), into.z.mul(reach)).toVar();
          const back = step(toBack, reach.add(1e-4)).toVar(), flat = step(toFlat, reach.add(1e-4)).mul(float(1).sub(back)).toVar();
          const ceiling = flat.mul(step(0, into.y));
          room.assign(mix(wallpaper.mul(0.8), wallpaper, back));
          room.assign(mix(room, mix(vec3(0.32, 0.2, 0.12), vec3(0.8, 0.77, 0.7), ceiling), flat));
          // A picture and a bed's head on the far wall; goods on shelves in a shop.
          const pic = step(abs(hit.x.sub(bay.mul(0.5))), 0.5).mul(step(abs(hit.y.sub(1.9)), 0.36)).mul(back);
          room.assign(mix(room, vec3(fract(own.mul(7)), fract(own.mul(13)), fract(own.mul(29))).mul(0.7).add(0.1), pic.mul(step(0.3, own))));
          const shelf = step(0.35, fract(hit.y.mul(1.6))).mul(ubHash(vec2(floor(hit.x.mul(3.4)).add(seed), floor(hit.y.mul(1.6)))).mul(0.9).add(0.2));
          room.assign(mix(room, vec3(0.75, 0.6, 0.5).mul(shelf), back.mul(shop)));
          // Brightest under the lamp in the middle.
          const lamp = vec3(bay.mul(0.5), HIGH - 0.35, DEEP * 0.45).sub(hit);
          dim.assign(clamp(float(2.4).div(dot(lamp, lamp).add(1.4)), 0.18, 1.6));
          // Curtains at the sides, drawn across in some.
          const drawn = mix(float(0.12), 0.72, step(0.72, fract(own.mul(91)))).mul(float(1).sub(shop)), folds = sin(q.x.mul(34)).mul(0.14).add(0.86);
          const curtain = smoothstep(px.negate(), px, abs(q.x).sub(size.x.mul(float(1).sub(drawn)))).toVar();
          room.assign(mix(room, vec3(0.78, 0.7, 0.62).mul(folds), curtain));
          dim.assign(mix(dim, 0.8, curtain));
        }
        // By day a room is dark and the sky and the street lie in the glass.
        const day = float(1).sub(night), reflected = worldLight.skyTint.mul(smoothstep(-0.4, 0.9, v.y.negate().add(ubNoise(vec2(run.mul(0.24), p.y.mul(0.2)).add(own)).mul(0.5))).mul(0.42).add(0.1)).mul(day);
        const mullion = max(smoothstep(float(0.035).add(px), float(0.035).sub(px), abs(q.x)).mul(S(WINDOWS.pair).add(S(WINDOWS.french))), smoothstep(float(0.03).add(px), float(0.03).sub(px), abs(q.y.sub(size.y.mul(0.35)))).mul(S(WINDOWS.shop).add(S(WINDOWS.curtain).mul(0.7)))).clamp(0, 1).toVar();
        c.assign(mix(c, mix(room.mul(0.16).mul(day.mul(0.8).add(0.2)), vec3(0.8, 0.77, 0.7), mullion), inside));
        const shine = room.mul(warm).mul(dim).mul(lit).mul(powerAt(w)).mul(mix(fract(own.mul(23)).mul(1.15).add(0.45), 2, shop)).add(reflected.mul(graze.mul(1.4).add(0.45)));
        glow.addAssign(shine.mul(inside).mul(float(1).sub(mullion)));
        smooth.assign(mix(smooth, 0.86, inside));
      });
    });
    const on = powerAt(w).toVar();
    if (walls) If(is('wall').mul(night).greaterThan(0.05), () => {
      // The street's neon on the front above it, and the crown's on the storey under it.
      const hue = floor(face.z.add(0.5).div(2048)).div(ACCENTS), ch = (o: number): N => clamp(abs(fract(hue.add(o)).mul(6).sub(3)).sub(1), 0, 1);
      const tint = pow(vec3(ch(0), ch(2 / 3), ch(1 / 3)).mul(0.86).add(0.14), vec3(2.2));
      const spill = pow(clamp(float(1).sub(face.y.div(2.6)), 0, 1), 2).mul(select(face.y.lessThan(0), smoothstep(-1.1, 0, face.y), 1));
      glow.addAssign(tint.mul(pow(paint.rgb, vec3(2.2)).add(0.12)).mul(spill).mul(night).mul(on).mul(0.62));
    });
    If(is('neon').greaterThan(0.5), () => {
      // A tube: white at its heart, its colour round it; a pale pipe by day.
      const hum = chase ? pow(sin(time.mul(3.2).sub(length(positionGeometry).mul(0.55)).add(atan(positionGeometry.y, positionGeometry.x).mul(2))).mul(0.5).add(0.5), 1.6).mul(1.1).add(0.25) : sin(time.mul(1.3).add(w.x.mul(0.05)).add(w.y.mul(0.07))).mul(0.07).add(0.95);
      glow.addAssign(c.mul(night.mul(2.2).add(0.1)).mul(hum).mul(on));
      c.assign(mix(c, vec3(0.8), 0.35).mul(0.6));
    }).ElseIf(is('lamp').greaterThan(0.5), () => {
      glow.addAssign(c.mul(night.mul(2.2).add(0.1)).mul(on));
    }).ElseIf(is('glass').greaterThan(0.5), () => {
      glow.addAssign(sky.mul(0.55).add(vec3(1, 0.72, 0.44).mul(night.mul(0.24)).mul(on)));
      c.assign(mix(c.mul(0.25), vec3(0.05, 0.14, 0.18), 0.72));
      smooth.assign(0.95);
    }).ElseIf(is('pool').greaterThan(0.5), () => {
      // Light on the floor of it, lit from under the water at night.
      const a = ubNoise(w.mul(1.5).add(vec2(time.mul(0.4), time.mul(0.23)))), b = ubNoise(w.mul(2.1).sub(vec2(time.mul(0.31), time.mul(-0.27))).add(4));
      const web = pow(float(1).sub(abs(a.sub(b))), 9).toVar();
      c.assign(c.mul(web.mul(0.5).add(0.75)));
      glow.addAssign(sky.mul(1.4).add(c.mul(web.add(0.5)).mul(night.mul(1.5)).mul(on)));
      smooth.assign(0.9);
    }).ElseIf(is('chrome').greaterThan(0.5), () => {
      const line = ubNoise(vec2(nrm.y.mul(5).add(v.y.mul(3)), run.mul(0.2))).toVar();
      glow.addAssign(worldLight.skyTint.mul(c).mul(line.mul(0.5).add(0.16)).mul(float(1).sub(night.mul(0.85))));
      c.mulAssign(line.mul(0.5).add(0.5));
      smooth.assign(0.75);
    }).ElseIf(is('metal').add(is('gloss')).greaterThan(0.5), () => {
      smooth.assign(0.55);
      glow.addAssign(sky.mul(is('gloss')).mul(0.5));
    }).ElseIf(is('tile').greaterThan(0.5), () => {
      // Barrel tiles in courses down the slope.
      const course = fract(p.y.mul(3.1)), barrel = abs(sin(run.add(p.x.add(p.z).mul(0.35)).mul(9)));
      const near = smoothstep(90, 25, far);
      c.mulAssign(mix(float(0.85), barrel.mul(0.45).add(0.6).mul(smoothstep(0, 0.25, course).mul(0.4).add(0.65)), near).mul(ubHash(vec2(floor(run.mul(2.9)), floor(p.y.mul(3.1)))).mul(0.25).add(0.88)));
    }).ElseIf(is('plank').greaterThan(0.5), () => {
      const along = mix(w.x.add(w.y), run, step(abs(nrm.y), 0.5)), board = floor(along.mul(4.6));
      const near = smoothstep(80, 15, far);
      c.mulAssign(mix(float(0.9), ubHash(vec2(board, 3)).mul(0.3).add(0.8).mul(float(1).sub(smoothstep(0.42, 0.5, abs(fract(along.mul(4.6)).sub(0.5))).mul(0.5))), near).mul(ubNoise(vec2(along.mul(3), p.y.add(w.x.sub(w.y)).mul(0.8))).mul(0.2).add(0.88)));
    }).ElseIf(is('stone').add(is('terrazzo')).greaterThan(0.5), () => {
      const near = smoothstep(26, 5, far), chip = ubHash(floor(w.mul(24).add(p.y.mul(13))));
      c.mulAssign(ubNoise(w.mul(0.5).add(p.y.mul(0.7))).mul(0.16).add(0.92));
      c.assign(mix(c, mix(vec3(0.85, 0.78, 0.7), vec3(0.36, 0.33, 0.34), step(0.5, fract(chip.mul(9)))), step(0.86, chip).mul(is('terrazzo')).mul(near).mul(0.5)));
      smooth.assign(is('terrazzo').mul(0.3).add(0.1));
      // Joints down a quay's wall, and weed where the tide gets to.
      const course = step(0.93, fract(p.y.mul(1.7))).max(step(0.96, fract(run.mul(0.6).add(floor(p.y.mul(1.7)).mul(0.5))))).mul(step(abs(nrm.y), 0.4)).mul(is('stone'));
      c.mulAssign(float(1).sub(course.mul(0.3).mul(smoothstep(120, 20, far))));
    }).ElseIf(is('canvas').greaterThan(0.5), () => {
      // The sun comes through cloth.
      glow.addAssign(c.mul(max(dot(nrm.negate(), islandEnv.sunDir), 0).mul(0.35).add(0.03)).mul(float(1).sub(night)));
    }).ElseIf(is('leaf').greaterThan(0.5), () => {
      c.mulAssign(ubNoise(w.mul(6).add(p.y.mul(5))).mul(0.9).add(0.5));
    });
    // Rain darkens what it soaks into, and puts a shine on it.
    const soaks = is('plaster').add(is('stone')).add(is('terrazzo')).add(is('plank')).add(is('tile')).add(is('wall').mul(0.6)).clamp(0, 1), wet = islandEnv.wetness.mul(soaks).mul(smoothstep(-0.2, 0.7, nrm.y).mul(0.75).add(0.25)).toVar();
    c.mulAssign(float(1).sub(wet.mul(0.34)));
    smooth.assign(max(smooth, wet.mul(0.72)));
    glow.addAssign(sky.mul(wet).mul(smoothstep(0.6, 0.95, nrm.y)).mul(0.35));
    // Job 85: opt-in baked 3D probes covering all 15 Palmera spans (zero extra draws, zero change when OFF).
    // - Fade smoothly strictly inside each box edge (no hard cut across tall Skyway pylons).
    // - Skip emissive finishes (`neon`, `lamp`, `glass`, `pool`) so the blue Skyway fascia strip stays pure blue at night.
    // - Dim diffuse albedo where baked GI applies so Curbside's own sky/hemi fill is replaced rather than doubled.
    if (palmeraBakedLight) {
      const nonEmit = float(1).sub(clamp(is('neon').add(is('lamp')).add(is('glass')).add(is('pool')), 0, 1)).toVar();
      const totalWt = float(0).toVar();
      const bakedIrr = vec3(0).toVar();
      for (const { grid, tex } of palmeraBakedLight.grids) {
        const pxFade = Math.min(20, (grid.max[0] - grid.min[0]) * 0.2);
        const pzFade = Math.min(18, (grid.max[2] - grid.min[2]) * 0.22);
        const pyTopFade = Math.min(5.5, (grid.max[1] - grid.min[1]) * 0.42);
        const fx = smoothstep(grid.min[0], grid.min[0] + pxFade, p.x).mul(smoothstep(grid.max[0], grid.max[0] - pxFade, p.x));
        const fy = smoothstep(grid.min[1] - 2.0, grid.min[1] + 0.8, p.y).mul(smoothstep(grid.max[1], grid.max[1] - pyTopFade, p.y));
        const fz = smoothstep(grid.min[2], grid.min[2] + pzFade, p.z).mul(smoothstep(grid.max[2], grid.max[2] - pzFade, p.z));
        const wt = fx.mul(fy).mul(fz).mul(nonEmit).toVar();
        const irr = createBakedProbeIrradianceNode(tex, grid, palmeraBakedLight.uniforms, p, nrm, {
          normalOffset: 0.9,
          minSkyFloor: 0.0,
          gain: 0.82,
        });
        bakedIrr.addAssign(irr.mul(wt));
        totalWt.addAssign(wt);
      }
      const cover = clamp(totalWt, 0, 1).mul(palmeraBakedLight.uniforms.uBakedMix).toVar();
      // Replace Curbside's own ambient/sky light where the bake covers so noon isn't brighter than before.
      c.mulAssign(mix(float(1), mix(float(0.62), float(0.84), night), cover));
      glow.addAssign(bakedIrr.mul(c));
    }
    return vec4(c.mul(ubCloudShade(w)), 1);
  })();
  m.roughnessNode = clamp(float(1).sub(smooth), 0.06, 1);
  m.metalness = 0;
  m.emissiveNode = glow;
  if (afloat) {
    // A slow roll and a lift, each boat in its own time; the long ones barely.
    const berth: N = attribute('aBerth', 'vec4'), own = berth.w.mul(6.283), off = positionGeometry.xz.sub(berth.xy), ease = clamp(float(9).div(berth.z), 0.12, 1);
    const roll = sin(time.mul(0.9).add(own)).mul(0.035).mul(ease), pitch = sin(time.mul(0.63).add(own.mul(2.1))).mul(0.02).mul(ease);
    m.positionNode = positionGeometry.add(vec3(positionGeometry.y.mul(roll), sin(time.mul(0.75).add(own.mul(1.7))).mul(0.07).mul(ease).sub(off.x.mul(roll)).sub(off.y.mul(pitch)), positionGeometry.y.mul(pitch)));
    m.userData.onGround = true;
  }
  addWorldLight(m, { sirens: true, blasts: true });
  setShadowCut(m, NO_CUT);
  return m;
}

export const meshOf = (m: Mesher, material: THREE.Material, name: string): THREE.Mesh => allAtOnce(meshSteps(m, material, name));

/** The same, so many corners at a time (`core/steps.ts`). */
export function* meshSteps(m: Mesher, material: THREE.Material, name: string): Steps<THREE.Mesh> {
  const g = new THREE.BufferGeometry(), n = m.position.length / 3;
  const pos = new Float32Array(n * 3), nor = new Int8Array(n * 4), col = new Uint8Array(n * 4), face = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    if (i && i % AT_ONCE === 0) yield 'corners';
    for (let j = 0; j < 3; j++) { pos[i * 3 + j] = m.position[i * 3 + j]; nor[i * 4 + j] = Math.round(m.normal[i * 3 + j] * 127); }
    for (let j = 0; j < 4; j++) { col[i * 4 + j] = Math.round(m.color[i * 4 + j] * 255); face[i * 4 + j] = m.face[i * 4 + j]; }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
  g.setAttribute('aFace', new THREE.BufferAttribute(face, 4));
  g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(m.index) : new Uint16Array(m.index), 1));
  if (n > AT_ONCE) yield 'corners';
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, material);
  mesh.name = name;
  return mesh;
}
