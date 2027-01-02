import * as THREE from 'three/webgpu';
import { materialColor, positionWorld, vec3, vec4 } from 'three/tsl';
import type { QualityTier } from '../../src/index';
import { lampHeads, powerAt, worldLight } from '../../src/kits/urban/index';
import type { PlanBuilding } from './cityPlan';
import { harbourLights } from './afterHoursSky';
import { textureContext } from '../../src/core/paper';

type Lamp = { x: number; z: number; heading: number };
const palette = ['#ff5277', '#09e6ff', '#ffb449', '#dd63ff', '#3cebb5', '#ff764d', '#82a5ff', '#ff65b1'];
const names = ['MUSE', 'HALO', 'NOVA', 'LUNA', 'MINT', 'FUEL', 'ECHO', 'DUSK'];
export const afterHoursBudget = (tier: QualityTier) =>
  tier === 'high' || tier === 'ultra'
    ? { range: 124, panels: 768, lamps: 176, rich: true }
    : { range: 68, panels: 192, lamps: 52, rich: false };

/** A single texture page. Each row holds one shop window, a projecting sign,
 * a dark mullion, and a patch of its neon colour for architectural cornices. */
function lightboxPage(rich: boolean) {
  const c = document.createElement('canvas');
  const k = rich ? 1 : 0.5;
  c.width = 640 * k;
  c.height = 1024 * k;
  const ctx = textureContext(c)!;
  ctx.scale(k, k);
  names.forEach((name, row) => {
    const tint = palette[row];
    ctx.save();
    ctx.translate(0, row * 128);
    ctx.fillStyle = '#0f1227';
    ctx.fillRect(0, 0, 640, 128);
    const glass = ctx.createLinearGradient(0, 10, 0, 125);
    glass.addColorStop(0, tint);
    glass.addColorStop(0.22, '#483253');
    glass.addColorStop(1, '#111528');
    ctx.fillStyle = glass;
    ctx.fillRect(7, 6, 496, 112);
    // Receding pendant fixtures, tables, bottle silhouettes and structural frames.
    for (let x = 30; x < 500; x += 64) {
      ctx.fillStyle = '#110f22';
      ctx.fillRect(x, 6, 2, 20);
      ctx.fillStyle = '#ffe1b2';
      ctx.fillRect(x - 6, 26, 14, 5);
      ctx.fillStyle = '#29223a';
      ctx.fillRect(x + 5, 70, 16, 45);
    }
    for (let x = 13; x < 495; x += 11) {
      const h = 5 + ((x * 7919 + row * 17) % 19);
      ctx.fillStyle = (x + row) % 4 === 0 ? tint : '#100e20';
      ctx.fillRect(x, 83 - h, 6, h);
    }
    ctx.fillStyle = '#0e1020';
    ctx.fillRect(6, 82, 495, 8);
    ctx.fillStyle = tint;
    ctx.fillRect(6, 90, 495, 2);
    ctx.fillStyle = '#14162c';
    ctx.fillRect(192, 18, 97, 97);
    ctx.font = '900 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = tint;
    ctx.fillText(name, 240, 58, 88);
    ctx.fillStyle = '#ecf4ff';
    ctx.fillRect(212, 66, 57, 2);
    ctx.fillStyle = '#080d19';
    for (const x of [6, 94, 190, 287, 391, 499]) ctx.fillRect(x, 4, 5, 119);
    ctx.fillStyle = tint;
    ctx.fillRect(518, 3, 39, 122);
    ctx.fillStyle = '#130e28';
    ctx.fillRect(520, 5, 35, 118);
    ctx.fillStyle = tint;
    ctx.font = '900 24px sans-serif';
    for (let j = 0; j < 4; j++) ctx.fillText(name[j], 537, 31 + j * 26);
    ctx.fillRect(565, 0, 35, 128);
    ctx.restore();
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** A view-local dynamic mesh. Layers are repacked on 12m cell crossings,
 * never per lamp per frame. Vertex and index storage is fixed at launch. */
class Panels {
  private readonly pos: THREE.BufferAttribute;
  private readonly uv: THREE.BufferAttribute;
  private readonly colour: THREE.BufferAttribute;
  private count = 0;
  limit = Infinity;
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial>;
  constructor(name: string, capacity: number, map: THREE.Texture, additive = false) {
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(capacity * 12), 3);
    this.uv = new THREE.BufferAttribute(new Float32Array(capacity * 8), 2);
    this.colour = new THREE.BufferAttribute(new Float32Array(capacity * 12), 3);
    g.setAttribute('position', this.pos.setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', this.uv.setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', this.colour.setUsage(THREE.DynamicDrawUsage));
    const indices = [];
    for (let i = 0; i < capacity * 4; i += 4) indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
    g.setIndex(indices);
    g.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicNodeMaterial({ map, vertexColors: true });
    mat.colorNode = materialColor.mul(vec4(vec3(powerAt(positionWorld.xz)), 1));
    if (additive) {
      mat.transparent = true;
      mat.blending = THREE.AdditiveBlending;
      mat.depthWrite = false;
      mat.fog = false;
    }
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
  }
  reset() {
    this.count = 0;
  }
  add(
    x: number,
    y: number,
    z: number,
    wx: number,
    wz: number,
    h: number,
    row: number,
    u: number,
    u2: number,
    gain: number,
    ground = false,
  ) {
    if (this.count >= this.limit || this.count * 4 >= this.pos.count) return;
    for (let j = 0; j < 4; j++) {
      const i = this.count * 4 + j;
      const dx = j === 0 || j === 3 ? -0.5 : 0.5;
      const dy = j < 2 ? -0.5 : 0.5;
      this.pos.setXYZ(
        i,
        x + dx * wx + (ground ? wz * h * dy : 0),
        y + (ground ? 0 : h * dy),
        z + dx * wz - (ground ? wx * h * dy : 0),
      );
      this.uv.setXY(i, dx < 0 ? u : u2, row < 0 ? dy + 0.5 : 1 - (row + (dy < 0 ? 0.99 : 0.01)) / 8);
      this.colour.setXYZ(i, gain, gain, gain);
    }
    this.count++;
  }
  flush() {
    for (const attr of [this.pos, this.uv, this.colour]) {
      attr.clearUpdateRanges();
      if (this.count) {
        attr.addUpdateRange(0, this.count * 4 * attr.itemSize);
        attr.needsUpdate = true;
      }
    }
    this.mesh.geometry.setDrawRange(0, this.count * 6);
  }
}

function lampCookie() {
  const n = 64,
    pixels = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const x = (((i % n) + 0.5) / n) * 2 - 1,
      y = ((Math.floor(i / n) + 0.5) / n) * 2 - 1;
    const a = Math.max(0, 1 - x * x - y * y);
    const ripple = 0.68 + 0.32 * Math.sin(Math.floor(i / n) * 39 + x * 2);
    const l = a * a * (0.11 + 0.56 * Math.exp(-x * x * 28) * ripple);
    pixels.set([255 * l, 138 * l, 73 * l, 255], i * 4);
  }
  const tex = new THREE.DataTexture(pixels, n, n);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

type Spatial = { x: number; z: number };
function nearby<T extends Spatial>(all: T[], x: number, z: number, r: number) {
  const d2 = (item: T) => (item.x - x) ** 2 + (item.z - z) ** 2;
  return all.filter((it) => d2(it) < r * r).sort((a, b) => d2(a) - d2(b));
}

export class AfterHours {
  readonly group = new THREE.Group();
  readonly sky: THREE.DataTexture;
  private readonly facades: Panels;
  private readonly pools: Panels;
  private readonly buildings: (Spatial & { b: PlanBuilding })[];
  private readonly lamps: Lamp[];
  private cellX = Infinity;
  private cellZ = Infinity;
  private rich = false;
  private readonly brokenHeads: THREE.Vector4[] = [];
  private brokenCount = 0;

  private lampStateChanged() {
    const n = worldLight.outCount.value;
    let changed = n !== this.brokenCount;
    this.brokenCount = n;
    for (let i = 0; i < Math.ceil(n / 2); i++) {
      const heads = worldLight.outLampValues[i];
      if (!this.brokenHeads[i]?.equals(heads)) {
        (this.brokenHeads[i] ??= new THREE.Vector4()).copy(heads);
        changed = true;
      }
    }
    return changed;
  }

  private broken({ x, z }: Lamp) {
    for (let i = 0; i < this.brokenCount; i++) {
      const h = this.brokenHeads[i >> 1];
      if ((x - (i & 1 ? h.z : h.x)) ** 2 + (z - (i & 1 ? h.w : h.y)) ** 2 < 0.01) return true;
    }
    return false;
  }

  constructor(city: readonly PlanBuilding[], posts: readonly Lamp[], tier: QualityTier) {
    this.group.name = 'after-hours';
    const budget = afterHoursBudget(tier);
    this.sky = harbourLights(budget.rich);
    this.facades = new Panels('lightboxes', budget.panels, lightboxPage(budget.rich));
    this.pools = new Panels('lamp ribbons', budget.lamps, lampCookie(), true);
    this.group.add(this.facades.mesh, this.pools.mesh);
    this.buildings = city
      .filter((b) => !b.civic && b.street !== 0)
      .map((b) => ({ x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2, b }));
    const heads = lampHeads(posts);
    this.lamps = posts.map((p, i) => ({ x: heads[2 * i], z: heads[2 * i + 1], heading: p.heading }));
    // The host disposes scene materials on map changes. The panorama is referenced
    // by shader nodes and needs its own release alongside the lightbox mesh.
    this.facades.mesh.material.addEventListener('dispose', () => this.sky.dispose());
  }

  update(camera: THREE.PerspectiveCamera, tier: QualityTier, overhead: boolean) {
    const night = worldLight.night.value;
    this.group.visible = !overhead && night > 0.08;
    if (!this.group.visible) return;
    const budget = afterHoursBudget(tier);
    this.pools.mesh.material.opacity = Math.min(1, night * 1.2);
    const x = Math.round(camera.position.x / 12) * 12,
      z = Math.round(camera.position.z / 12) * 12;
    if (!this.lampStateChanged() && x === this.cellX && z === this.cellZ && this.rich === budget.rich) return;
    this.cellX = x;
    this.cellZ = z;
    this.rich = budget.rich;
    this.facades.limit = budget.panels;
    this.facades.reset();
    this.pools.reset();
    for (const { b } of nearby(this.buildings, x, z, budget.range)) {
      for (let side = 0; side < 4; side++) {
        if (!(b.street & (1 << side))) continue;
        const ox = [0, 1, 0, -1][side],
          oz = [-1, 0, 1, 0][side];
        const mx = (ox > 0 ? b.maxX : ox < 0 ? b.minX : (b.minX + b.maxX) / 2) + ox * 0.055;
        const mz = (oz > 0 ? b.maxZ : oz < 0 ? b.minZ : (b.minZ + b.maxZ) / 2) + oz * 0.055;
        const width = ox === 0 ? b.maxX - b.minX : b.maxZ - b.minZ;
        const row = (b.lot * 13 + side * 3 + Math.floor(b.lot / 8)) & 7;
        const panel = (
          u: number,
          v: number,
          dx: number,
          y: number,
          w: number,
          h: number,
          gain: number,
          variant = row,
        ) => {
          this.facades.add(mx + oz * dx, y, mz - ox * dx, oz * w, -ox * w, h, variant, u / 640, v / 640, gain);
        };
        if (b.district !== 'residential' && width > 6) {
          const bays = Math.max(1, Math.round(width / 10)),
            w = width / bays;
          for (let i = 0; i < bays; i++)
            panel(0, 510, (i + 0.5) * w - width / 2, 1.42, w - 0.46, 2.45, 1.13, (row + i * 3) % 8);
          if ((row % 3 !== 0 || b.district === 'arts') && b.height > 7) {
            const bx = mx + ox * 0.83 + oz * width * 0.34,
              bz = mz + oz * 0.83 - ox * width * 0.34;
            for (const s of [-1, 1])
              this.facades.add(
                bx + s * oz * 0.06,
                5.45,
                bz - s * ox * 0.06,
                ox * s * 1.62,
                oz * s * 1.62,
                4.25,
                row,
                516 / 640,
                559 / 640,
                3.2,
              );
          }
        }
        // Tower ribs interrupt the large luminous slabs. The top edge is a return of neon.
        panel(611, 625, 0, 3.06, width, 0.32, 1);
        panel(571, 593, 0, 3.27, width, 0.065, 2.4);
        if (budget.rich && b.height > 6) {
          for (let dx = -width / 2 + 0.23; dx < width / 2; dx += 4.5)
            panel(611, 625, dx, (3.38 + b.height) / 2, 0.13, b.height - 3.38, 1);
        }
      }
    }
    this.facades.flush();
    for (const lamp of nearby(this.lamps, x, z, budget.range).slice(0, budget.lamps)) {
      if (this.broken(lamp)) continue;
      const dx = Math.sin(lamp.heading),
        dz = Math.cos(lamp.heading);
      this.pools.add(lamp.x, 0.049, lamp.z, dx * 5, dz * 5, 2.24, -1, 0, 1, 0.44, true);
    }
    this.pools.flush();
  }
}
