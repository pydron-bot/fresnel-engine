/**
 * Who Palmera's front belongs to: sunbathers on the loungers, joggers (some with a dog) and roller skaters on the
 * boards, surfers on the break and two games of volleyball. They are extras beside the crowd the town simulates: a few
 * instanced models whose limbs swing in the shader, the nearest ones drawn, and all of them get out of the way.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { addWorldLight, worldLight, type CityMapFile } from '../../../src/kits/urban/index';
import { islandEnv, ubCloudShade, type N } from '../island/ubTsl';
import { beachBack, COURTS, STAGE, waterline } from './layout';
import { FINISH } from './mesher';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { abs, attribute, clamp, dot, float, Fn, max, mix, normalWorldGeometry, normalize, positionGeometry, positionWorld, pow, sin, smoothstep, step, varying, vec3, vec4 } = TSL as any;

/** Where a wave is caught, and where it is left, m out from the water's edge. */
const BREAK = { from: 38, to: 8 } as const;
const COLOURS = [0xff5d73, 0xffd166, 0x18b3a8, 0xf7f3e8, 0x5a7bd8, 0xff9a4d, 0x20283a, 0xc57be0, 0x7fd8ff, 0xe8443a].map((c) => new THREE.Color(c));
const DOGS = [0xd9b98c, 0x2c2622, 0xf1ece2, 0x9a5f38].map((c) => new THREE.Color(c));
const SKIN = [1, 0.82, 0.62, 0.45, 0.3, 0.92];
const frac = (v: number): number => v - Math.floor(v), roll = (k: number, j: number): number => frac(Math.sin(k * 127.1 + j * 311.7) * 43758.5453);

/** Cloth takes each one's colour, skin its shade; `aGait`: how far the limbs swing, how fast, whose turn it is, lean. */
function crowdMaterial(kind: 'figure' | 'dog' | 'still'): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8 });
  m.name = `palmera-people-${kind}`;
  const paint: N = attribute('color', 'vec4'), tint: N = varying(attribute('aTint', 'vec4'), 'vExtraTint'), gait: N = attribute('aGait', 'vec4'), P = positionGeometry;
  const beat = sin(worldLight.time.mul(gait.y).add(gait.z)), side = step(0, P.x).mul(2).sub(1);
  if (kind === 'figure') {
    // Legs from the hip, arms from the shoulder the other way, a knee that lifts, a body that leans and bobs.
    const leg = smoothstep(0.92, 0.12, P.y), arm = smoothstep(0.17, 0.215, abs(P.x)).mul(smoothstep(1.46, 0.95, P.y)).mul(step(0.86, P.y));
    const swing = beat.mul(side).mul(gait.x), up = max(swing.negate(), 0).mul(smoothstep(0.6, 0.1, P.y)).mul(0.34);
    const lean = gait.w.mul(P.y);
    m.positionNode = P.add(vec3(0, up.add(abs(beat).mul(gait.x).mul(0.09)), swing.mul(leg.mul(0.62).sub(arm.mul(0.5))).add(lean.mul(0.35))));
  } else if (kind === 'dog') {
    const leg = smoothstep(0.42, 0.04, P.y), pair = side.mul(step(0, P.z).mul(2).sub(1));
    m.positionNode = P.add(vec3(sin(worldLight.time.mul(9)).mul(step(P.z, -0.36)).mul(0.07), abs(beat).mul(0.05), beat.mul(pair).mul(leg).mul(gait.x).mul(0.3)));
  }
  const look: N = varying(paint, 'vExtraPaint');
  m.colorNode = Fn(() => {
    const finish = look.a.mul(255), cloth = step(abs(finish.sub(FINISH.canvas)), 8), skin = step(abs(finish.sub(FINISH.plaster)), 8);
    const c = pow(look.rgb, vec3(2.2)).toVar();
    c.assign(mix(c, c.mul(tint.rgb), cloth));
    c.mulAssign(mix(float(1), tint.a, skin));
    return vec4(c.mul(ubCloudShade(positionWorld.xz)), 1);
  })();
  // Skin and cloth let some of the sun through at their edges.
  m.emissiveNode = pow(look.rgb, vec3(2.2)).mul(clamp(dot(normalize(normalWorldGeometry), islandEnv.sunDir).mul(-0.3), 0, 1)).mul(0.12).mul(float(1).sub(worldLight.night));
  addWorldLight(m, { sirens: true });
  return m;
}

interface Someone { x: number; z: number; rot: number; tint: THREE.Color; skin: number; /** Seen by day only. */ day: boolean; y: number; gait: [number, number, number, number] }
/** Models of one kind, as many as fit: refilled with whoever is near. */
class Pool {
  readonly mesh: THREE.InstancedMesh;
  private readonly tint: THREE.InstancedBufferAttribute;
  private readonly gait: THREE.InstancedBufferAttribute;
  private readonly m = new THREE.Matrix4();
  private readonly e = new THREE.Euler();
  private n = 0;
  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, readonly most: number, name: string) {
    this.tint = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4);
    this.gait = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4);
    geometry.setAttribute('aTint', this.tint);
    geometry.setAttribute('aGait', this.gait);
    this.mesh = new THREE.InstancedMesh(geometry, material, most);
    this.mesh.name = `palmera-${name}`;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.count = 0;
  }
  start(): void { this.n = 0; }
  put(p: Someone, tilt = 0): void {
    if (this.n >= this.most) return;
    this.m.makeRotationFromEuler(this.e.set(tilt, p.rot, 0, 'YXZ')).setPosition(p.x, p.y, p.z);
    this.mesh.setMatrixAt(this.n, this.m);
    this.tint.setXYZW(this.n, p.tint.r, p.tint.g, p.tint.b, p.skin);
    this.gait.setXYZW(this.n++, ...p.gait);
  }
  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    this.mesh.instanceMatrix.needsUpdate = this.tint.needsUpdate = this.gait.needsUpdate = true;
  }
}

/** Up and down the boards at a steady speed, m/s; `lane`: across them. */
interface Mover { at: number; speed: number; lane: number; skates: boolean; dog: boolean; who: Someone; aside: number }

export interface FrontPeople { update(time: number, night: number, x: number, z: number, wet: number): void; dispose(): void }
/** `reach`: how far off anybody is drawn, m. */
export function frontPeople(group: THREE.Group, models: ReadonlyMap<'Figure' | 'Sunbather' | 'Dog' | 'Surfboard', THREE.BufferGeometry>, map: Pick<CityMapFile, 'props'>, size: { reach: number; share: number }): FrontPeople {
  const someone = (k: number, x: number, z: number, rot: number, day = true): Someone => ({ x, z, rot, y: 0, tint: COLOURS[Math.floor(roll(k, 1) * COLOURS.length)], skin: SKIN[Math.floor(roll(k, 2) * SKIN.length)], day, gait: [0, 0, 0, 0] });
  // Six loungers in ten are taken; nudge forward/up slightly so bodies rest on the cushion instead of clipping the backrest.
  const bathers = (map.props ?? []).filter((p) => p.kind === 'beach_lounger').flatMap((p, k) => {
    if (roll(k, 3) >= 0.62) return [];
    const rot = p.heading ?? 0;
    const s = someone(k, p.x + Math.sin(rot) * 0.16, p.z + Math.cos(rot) * 0.16, rot);
    s.y = 0.05;
    return [s];
  });
  const from = -436, long = 750, movers: Mover[] = Array.from({ length: Math.round(46 * size.share) }, (_, k) => {
    const skates = k % 5 < 2, who = someone(k + 900, 0, 0, 0, k % 4 !== 3);
    who.gait = skates ? [0.32, 3.1, k * 2.1, 0.2] : [0.62, 8.6, k * 2.1, 0.12];
    return { at: roll(k, 5) * long * 2, speed: skates ? 4.4 + roll(k, 6) * 1.8 : 2.6 + roll(k, 6) * 0.7, lane: 1.1 + roll(k, 7) * 2, skates, dog: !skates && k % 3 === 0, who, aside: 0 };
  });
  const surfers = Array.from({ length: 9 }, (_, k) => ({ k, z: -330 + k * 74 + roll(k, 4) * 30, off: roll(k, 5) * 40, who: someone(k + 700, 0, 0, 0) })).filter((s) => Math.abs(s.z - 60) > 46);
  const teams = COURTS.flatMap((z, c) => [[-5.2, -2], [-5.6, 2.2], [5.4, -2.3], [5, 2]].map(([dx, dz], i) => ({ court: c, i, x: beachBack(z) - 26 + dx, z: z + dz, side: Math.sign(dx), who: someone(c * 4 + i + 500, 0, 0, dx < 0 ? Math.PI / 2 : -Math.PI / 2) })));
  const dancers = Array.from({ length: 14 }, (_, k) => someone(k + 300, STAGE.x - 15 - roll(k, 8) * 13, STAGE.z + (roll(k, 9) - 0.5) * 20, Math.PI / 2, false));
  const look = crowdMaterial('figure'), still = crowdMaterial('still'), hound = crowdMaterial('dog');
  const figures = new Pool(models.get('Figure')!, look, Math.round(48 * size.share) + 16, 'figures'), lying = new Pool(models.get('Sunbather')!, still, Math.round(96 * size.share), 'sunbathers'), dogs = new Pool(models.get('Dog')!, hound, 10, 'dogs'), boards = new Pool(models.get('Surfboard')!, still, 9, 'surfboards');
  const pools = [figures, lying, dogs, boards];
  for (const p of pools) group.add(p.mesh);
  let last = 0, sat = -1e9, sx = 0, sz = 0, sn = 0;
  const near = (p: { x: number; z: number }, x: number, z: number) => Math.hypot(p.x - x, p.z - z) < size.reach;
  return {
    update(time, night, x, z, wet) {
      const dt = Math.min(0.1, Math.max(0, time - last)), dry = wet < 0.25, day = night < 0.45 && dry;
      last = time;
      // Nobody lying down goes anywhere: looked at again when the player has moved, or the sun has.
      if (time - sat > 2 && (Math.hypot(x - sx, z - sz) > 6 || Math.abs(night - sn) > 0.1 || time - sat > 20)) {
        sat = time; sx = x; sz = z; sn = night;
        lying.start();
        if (day) for (const p of bathers) if (near(p, x, z)) lying.put(p);
        lying.end();
      }
      figures.start();
      dogs.start();
      boards.start();
      for (const m of movers) {
        m.at = (m.at + m.speed * dt) % (long * 2);
        const back = m.at > long, s = back ? long * 2 - m.at : m.at, pz = from + s, p = m.who;
        if ((p.day && !day) || !dry) continue;
        const px = beachBack(pz) + 5 + (back ? m.lane : -m.lane), away = Math.hypot(px - x, pz - z);
        if (away > size.reach) continue;
        // Out of the way of whoever comes at them, and back.
        const want = away < 7 ? (px >= x ? 1 : -1) * (7 - away) * 0.55 : 0;
        m.aside += (want - m.aside) * Math.min(1, dt * 7);
        p.x = px + m.aside + (m.skates ? Math.sin(time * 1.55 + m.lane * 9) * 0.32 : 0);
        p.z = pz;
        p.rot = (back ? Math.PI : 0) + (m.skates ? Math.cos(time * 1.55 + m.lane * 9) * 0.3 * (back ? -1 : 1) : 0);
        figures.put(p);
        if (m.dog) { const d: Someone = { ...p, x: p.x + 0.7, z: p.z + (back ? -0.9 : 0.9), tint: DOGS[Math.floor(p.gait[2]) % DOGS.length], gait: [1, 11, p.gait[2], 0] }; dogs.put(d); }
      }
      if (day) {
        for (const s of surfers) {
          // In on a wave, slantwise; back out lying on the board.
          const t = (time + s.off) % 40, riding = t < 13, u = riding ? t / 13 : (t - 13) / 27, out = riding ? BREAK.from + (BREAK.to - BREAK.from) * u : BREAK.to + (BREAK.from - BREAK.to) * u;
          const pz = s.z + (riding ? u : 1 - u) * 17, px = waterline(pz) - out;
          if (!near({ x: px, z: pz }, x, z)) continue;
          const p = s.who, bob = Math.sin(time * 1.1 + s.k) * 0.12;
          p.x = px; p.z = pz; p.rot = riding ? Math.PI / 2 - 0.45 : -Math.PI / 2; p.y = bob + (riding ? 0.35 : 0.04);
          boards.put(p, riding ? -0.1 : 0);
          p.gait = riding ? [0.5, 0.01, 1.57, -0.35] : [0.4, 2.4, s.k, 0];
          p.y += riding ? 0 : 0.12;
          if (riding) { p.rot += 1.1; figures.put(p); } else { const c = Math.sin(p.rot), d = Math.cos(p.rot); p.x -= c * 0.9; p.z -= d * 0.9; figures.put(p, Math.PI / 2); }
        }
        for (const v of teams) {
          const p = v.who, rally = time * 0.55 + v.court * 0.37, turn = Math.floor(rally) % 4 === [0, 2, 1, 3][v.i], u = frac(rally);
          p.x = v.x + Math.sin(time * 0.7 + v.i * 2) * 0.6;
          p.z = v.z + Math.cos(time * 0.55 + v.i) * 0.7;
          if (!near(p, x, z)) continue;
          p.y = turn && u < 0.45 ? Math.sin((u / 0.45) * Math.PI) * 0.45 : 0;
          p.gait = [0.18, 5, v.i, 0.12];
          figures.put(p);
        }
      }
      // After dark a few dance on the sand by the stage whether or not there is a band.
      if (dry && night > 0.6) for (const [k, p] of dancers.entries()) if (near(p, x, z)) { p.y = Math.abs(Math.sin(time * 3.2 + k)) * 0.07; p.rot = Math.PI / 2 + Math.sin(time * 1.1 + k * 1.9) * 0.7; p.gait = [0.3, 6.4, k, 0]; figures.put(p); }
      figures.end();
      dogs.end();
      boards.end();
    },
    dispose() { for (const p of pools) { p.mesh.removeFromParent(); p.mesh.geometry.dispose(); p.mesh.dispose(); } look.dispose(); still.dispose(); hound.dispose(); },
  };
}
