import * as T from 'three/webgpu';
import { attribute, materialColor, texture, uv, vec2 } from 'three/tsl';
import { shopWindows, windowStyle } from './shopWindows';
import type { MapLotDef } from '../../src/world/cityMap';
import type { PlanBuilding } from './cityPlan';
import { bayDamage, breached } from './facadeDamage';
export { breached } from './facadeDamage';
import type { Breach } from '../../src/world/breaches';

const styles = [
  ['HOTEL', '#bd2854'],
  ['CAFE', '#007e89'],
  ['LUNA', '#673fea'],
] as const;
const parts = ['Arcade', 'Loggia', 'Cornice', 'Blade', 'Counter'] as const;
/** The batches after the kit's parts: the signs, then the windows. */
const SIGNS = parts.length;
const WINDOWS = SIGNS + 1;
const finishes = [0xffffff, 0xffd7af, 0xb6cde3, 0xe3aebb, 0x9be8cf].map((c) => new T.Color(c));
const cell = 32;
type Bay = {
  x: number;
  z: number;
  yaw: number;
  w: number;
  h: number;
  room: number;
  sign: number;
  balcony: boolean;
  finish: number;
  counter: boolean;
  distance: number;
};

type FrontBuilding = PlanBuilding & { shopName?: string };

/** Street-facing port lots are aligned to their bank. Keep the service
 * stations and warehouses free of retail detail. Wrap the exposed ends. */
export function portFronts(lots: readonly MapLotDef[]): FrontBuilding[] {
  const buildings: FrontBuilding[] = [];
  lots.forEach((l, lot) => {
    if (l.kind !== 'shop' && l.kind !== 'motel') return;
    const south = Math.cos(l.rot) > 0;
    const shop = l.kind === 'shop';
    buildings.push({
      lot, minX: l.x - l.w / 2, maxX: l.x + l.w / 2, minZ: l.z - l.d / 2, maxZ: l.z + l.d / 2,
      height: l.h, tint: l.seed, street: (south ? 4 : 1) | (shop ? 10 : 0),
      district: shop ? 'oldtown' : 'downtown', shopName: shop ? l.sign ?? 'QUAY' : 'HOTEL',
    });
  });
  return buildings;
}

/** Split only street-facing walls, with one sign per frontage at most. */
export function frontage(b: FrontBuilding): Bay[] {
  const bays: Bay[] = [];
  if (b.civic || b.height < 3.4) return bays;
  for (let side = 0; side < 4; side++) {
    if (!(b.street & (1 << side))) continue;
    const yaw = ((2 - side) * Math.PI) / 2,
      nx = Math.sin(yaw),
      nz = Math.cos(yaw);
    const dx = b.maxX - b.minX,
      dz = b.maxZ - b.minZ;
    const length = side % 2 ? dz : dx,
      depth = side % 2 ? dx : dz;
    if (length < 3.8) continue;
    const count = Math.max(1, Math.round(length / 5.5)),
      w = length / count;
    for (let i = 0; i < count; i++) {
      const offset = (i + 0.5) * w - length / 2;
      const business = b.shopName;
      const workshop = business && /FREIGHT|SALVAGE|NET WORKS|CRATE|ICE|CUSTOMS/.test(business);
      const room = business === 'TIDE CAFE' || business === 'BRINE' ? 0 :
        business === 'RADIO' || business === 'WAVEBAND' ? 2 : workshop ? 3 : undefined;
      bays.push({
        x: (b.minX + b.maxX + nx * depth) / 2 + nz * offset,
        z: (b.minZ + b.maxZ + nz * depth) / 2 - nx * offset,
        w,
        h: b.height,
        yaw,
        distance: 0,
        room: room ?? windowStyle(b.district, b.lot, side, i),
        finish: (b.lot * 3 + side + Math.floor(i / 2)) % finishes.length,
        counter: !workshop && b.district !== 'industrial' && (i + b.lot + side) % 3 === 1,
        balcony: !workshop && b.height >= 7 && b.district !== 'industrial' && (b.lot + i) % 2 === 0,
        sign: business && business !== 'HOTEL' ? -1 : business === 'HOTEL' ?
          (b.height > 7.9 && i === Math.floor(count / 2) ? 0 : -1) :
          b.height >= 7.9 &&
          b.district !== 'residential' &&
          i === Math.floor(count / 2) &&
          (b.lot + side) % 3 !== 0
            ? (b.lot + side * 2) % styles.length
            : -1,
      });
    }
  }
  return bays;
}

/** A sign's cell in the atlas, px: the panel's 128 x 384 with its colour carried on round it, so no mip mixes two. */
const SIGN_CELL = 170;
const SIGN_EDGE = 21;

/** Every sign's lettering side by side: the signs are one draw, whatever words are in view. */
function lettering(panel: T.BufferGeometry, capacity: number) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 384;
  const g = c.getContext('2d')!;
  styles.forEach((style, i) => {
    g.save();
    g.translate(i * SIGN_CELL + SIGN_EDGE, 0);
    paintSign(g, style);
    g.restore();
  });
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  const word = new T.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(T.DynamicDrawUsage);
  panel.setAttribute('signWord', word);
  const material = new T.MeshBasicNodeMaterial();
  material.name = 'street-signs';
  const at = uv();
  const u = at.x.mul(128).add(SIGN_EDGE).add(attribute<'float'>('signWord', 'float').mul(SIGN_CELL)).div(512);
  material.colorNode = materialColor.mul(texture(map, vec2(u, at.y)));
  return { material, map, word };
}

function paintSign(g: CanvasRenderingContext2D, [word, color]: (typeof styles)[number]) {
  g.fillStyle = color;
  g.fillRect(-SIGN_EDGE, 0, SIGN_CELL, 384);
  g.fillRect(0, 0, 128, 384);
  g.strokeStyle = '#ffe6b1';
  g.lineWidth = 4;
  g.strokeRect(6, 6, 116, 372);
  g.shadowColor = '#ffd693';
  g.shadowBlur = 9;
  g.fillStyle = '#ffffee';
  g.font = '900 68px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < word.length; i++) g.fillText(word[i], 64, 18 + ((i + 0.5) * 352) / word.length);
}

export class StreetFronts {
  private hits = new Map<Bay, ReturnType<typeof bayDamage>>();
  private stamp = 0;
  private loose: { b: Bay; idx: number; y: number; age: number }[] = [];
  private standing: number[] = [];
  private tilt = new T.Matrix4();
  private released = 0;
  private windows?: ReturnType<typeof shopWindows>;
  private cells = new Map<string, Bay[]>();
  private batches: T.InstancedMesh[] = [];
  private signs?: ReturnType<typeof lettering>;
  /** How many panels of each sign stand. */
  private readonly signCounts = styles.map(() => 0);
  private key = '';
  private matrix = new T.Matrix4();
  private scale = new T.Vector3();
  private disposed = false;
  constructor(
    private scene: T.Scene,
    buildings: readonly PlanBuilding[],
  ) {
    for (const b of buildings)
      for (const bay of frontage(b)) {
        const key = Math.floor(bay.x / cell) + ',' + Math.floor(bay.z / cell);
        if (!this.cells.has(key)) this.cells.set(key, []);
        this.cells.get(key)!.push(bay);
      }
  }
  install(root: T.Object3D, atlas?: T.Texture) {
    const sources = parts.map((name) => root.getObjectByName(name) as T.Mesh);
    const valid = sources.every((m) => m?.geometry?.hasAttribute('color'));
    root.traverse((o) => {
      if (o instanceof T.Mesh) {
        if (this.disposed || !valid || !sources.includes(o)) o.geometry.dispose();
        for (const mat of [o.material].flat()) mat.dispose();
      }
    });
    if (this.disposed || !valid) atlas?.dispose();
    if (this.disposed) return;
    if (!valid) throw new Error('Incomplete storefront kit');
    const enamel = new T.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.6 });
    enamel.name = 'street-enamel';
    const add = (geometry: T.BufferGeometry, material: T.Material, n: number) => {
      const m = new T.InstancedMesh(geometry, material, n);
      m.name = 'StreetFronts ' + this.batches.length;
      m.frustumCulled = false;
      m.count = 0;
      m.visible = false;
      m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      this.batches.push(m);
      this.scene.add(m);
    };
    for (const m of sources) {
      add(m.geometry, enamel, 192);
      // The paint is there from the start, though no such part may stand near the first view: its shader reads it.
      this.batches.at(-1)!.setColorAt(0, finishes[0]);
    }
    const panel = new T.PlaneGeometry(1.06, 3.02);
    this.signs = lettering(panel, 384);
    add(panel, this.signs.material, 384);
    if (atlas) {
      this.windows = shopWindows(atlas, 192);
      add(this.windows.pane, this.windows.material, 192);
    }
  }
  /** Frame a real street window for a short showcase shot. No changes to player or world state. */
  findShop(p: T.Vector3, room: number) {
    let nearest: Bay | undefined;
    let distance = Infinity;
    for (const list of this.cells.values())
      for (const b of list) {
        if (room === -1 ? !b.balcony || b.sign < 0 || b.h > 16 : b.counter || b.room !== room) continue;
        const d = (b.x - p.x) ** 2 + (b.z - p.z) ** 2;
        if (d < distance) {
          nearest = b;
          distance = d;
        }
      }
    return nearest;
  }
  get damage() {
    return { breached: this.hits.size, falling: this.loose.length, detached: this.released };
  }

  private resolveDamage(slots: readonly (Breach | null)[], p: T.Vector3, small: boolean, serial: number) {
    const prior = this.hits;
    this.hits = new Map();
    if (!serial) {
      this.loose.length = this.released = 0;
      return;
    }
    // Search the cell containing each live scar and its neighbours, independent of camera movement.
    for (const hit of slots) {
      if (!hit) continue;
      const x = Math.floor(hit.x / cell),
        z = Math.floor(hit.z / cell);
      for (let i = x - 1; i <= x + 1; i++)
        for (let j = z - 1; j <= z + 1; j++) {
          const list = this.cells.get(i + ',' + j);
          if (!list) continue;
          for (const b of list) {
            if (this.hits.has(b) || !breached(b, [hit])) continue;
            const damage = bayDamage(b, slots);
            this.hits.set(b, damage);
            if (Math.hypot(p.x - b.x, p.z - b.z) > (small ? 58 : 100)) continue;
            const old = prior.get(b);
            const release = (idx: number, y: number) => {
              if (this.loose.length >= (small ? 6 : 16)) return;
              this.loose.push({ b, idx, y, age: 0 });
              this.released++;
            };
            if (b.balcony && damage.balcony && !old?.balcony) release(1, 3.48);
            if (b.sign >= 0 && damage.sign && !old?.sign) release(3, 3.85);
            if (b.h >= 4.3 && damage.cornice && !old?.cornice) release(2, b.h - 0.73);
          }
        }
    }
    this.loose = this.loose.filter(({ b }) => this.hits.has(b));
  }

  // Append airborne pieces to the existing material batches. Only those batches change between cell updates.
  private animate(dt: number) {
    if (!this.loose.length) return;
    for (let i = 1; i <= 3; i++) this.batches[i].count = this.standing[i];
    for (let i = this.loose.length - 1; i >= 0; i--) {
      const piece = this.loose[i];
      const { b, idx, y } = piece;
      const m = this.batches[idx];
      const t = (piece.age += dt);
      const impact = Math.sqrt(y / 4.905);
      const rest = Math.max(0, t - impact);
      if (rest > 1.25) {
        this.loose.splice(i, 1);
        continue;
      }
      if (m.count >= m.instanceMatrix.count) continue;
      const shrink = Math.min(1, (1.25 - rest) * 2.5);
      const out = 0.12 + (1.55 + idx * 0.38) * Math.min(t, impact) + Math.min(rest, 0.32);
      const height = Math.max(0, y - 4.905 * t * t) + Math.max(0, rest * (1.26 - 4.905 * rest));
      const turn = (Math.min(1, t / impact) * Math.PI) / 2;
      this.matrix.makeRotationY(b.yaw).multiply(this.tilt.makeRotationX(turn));
      this.matrix.scale(this.scale.set(idx === 3 ? 1 : b.w / 5.5, 1, 1).multiplyScalar(shrink));
      this.matrix.setPosition(
        b.x + Math.sin(b.yaw) * out,
        height + 0.08 + Math.sin(turn) * shrink * (idx === 3 ? 1.68 : idx === 1 ? 1.14 : 0.6),
        b.z + Math.cos(b.yaw) * out,
      );
      m.setColorAt(m.count, finishes[b.finish]);
      m.setMatrixAt(m.count++, this.matrix);
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    for (let i = 1; i <= 3; i++) this.batches[i].visible = this.batches[i].count > 0;
  }

  /** What stands in the street: each part of the kit, each sign, the shop windows. */
  get counts() {
    const n = this.batches.map((m) => m.count);
    return n.length ? [...n.slice(0, SIGNS), ...this.signCounts, ...n.slice(SIGNS + 1)] : n;
  }
  update(p: T.Vector3, night: number, small: boolean, slots: readonly (Breach | null)[], dt = 0) {
    if (!this.batches.length) return;
    this.signs?.material.color.setScalar(1.25 - night * 0.45);
    if (this.windows) this.windows.night.value = night;
    const x = Math.round(p.x / 4) * 4,
      z = Math.round(p.z / 4) * 4,
      high = p.y > 32;
    let serial = 0;
    for (const hit of slots) if (hit) serial = Math.max(serial, hit.serial);
    const key = [x, z, high, small, serial].join('/');
    if (key === this.key) return this.animate(dt);
    if (serial !== this.stamp) {
      this.resolveDamage(slots, p, small, serial);
      this.stamp = serial;
    }
    this.key = key;
    const radius = small ? 58 : 100,
      near: Bay[] = [];
    if (!high)
      for (let i = Math.floor((x - radius) / cell); i <= Math.floor((x + radius) / cell); i++)
        for (let j = Math.floor((z - radius) / cell); j <= Math.floor((z + radius) / cell); j++) {
          const bucket = this.cells.get(i + ',' + j);
          if (!bucket) continue;
          for (const b of bucket) {
            const dx = x - b.x,
              dz = z - b.z;
            b.distance = dx * dx + dz * dz;
            if (b.distance > radius * radius || dx * Math.sin(b.yaw) + dz * Math.cos(b.yaw) < -5) continue;
            near.push(b);
          }
        }
    near.sort((a, b) => a.distance - b.distance);
    for (const m of this.batches) m.count = 0;
    this.signCounts.fill(0);
    const put = (idx: number, b: Bay, y: number, scale = 1, out = 0, side = 0) => {
      const m = this.batches[idx];
      this.matrix.makeRotationY(b.yaw + (side * Math.PI) / 2).scale(this.scale.set(scale, 1, 1));
      this.matrix.setPosition(
        b.x + Math.sin(b.yaw) * out + Math.cos(b.yaw) * side * 0.114,
        y,
        b.z + Math.cos(b.yaw) * out - Math.sin(b.yaw) * side * 0.114,
      );
      if (idx < parts.length) m.setColorAt(m.count, finishes[b.finish]);
      m.setMatrixAt(m.count++, this.matrix);
    };
    for (const b of near.slice(0, small ? 64 : 192)) {
      const width = b.w / 5.5;
      const damage = this.hits.get(b);
      if (!damage) put(b.counter ? 4 : 0, b, 0.025, width);
      if (!damage && !b.counter && this.windows) {
        this.windows.set(this.batches[WINDOWS].count, b.room);
        put(WINDOWS, b, 0.025, width);
      }
      if (b.balcony && !damage?.balcony) put(1, b, 3.48, width);
      if (b.h >= 4.3 && !damage?.cornice) put(2, b, b.h - 0.73, width);
      if (b.sign >= 0 && !damage?.sign) {
        put(3, b, 3.85);
        for (const side of [-1, 1]) {
          this.signs?.word.setX(this.batches[SIGNS].count, b.sign);
          this.signCounts[b.sign]++;
          put(SIGNS, b, 5.58, 1, 1.005, side);
        }
      }
    }
    this.standing = this.batches.map((m) => m.count);
    if (this.signs) this.signs.word.needsUpdate = true;
    this.animate(dt);
    this.windows?.flush();
    for (const m of this.batches) {
      m.visible = m.count > 0;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
  dispose() {
    this.disposed = true;
    this.windows?.dispose();
    for (const m of this.batches) {
      m.removeFromParent();
      m.dispose();
    }
    for (const g of new Set(this.batches.map((m) => m.geometry))) g.dispose();
    for (const material of new Set(this.batches.flatMap((m) => m.material))) material.dispose();
    this.signs?.map.dispose();
    this.batches = [];
    this.hits.clear();
    this.loose.length = 0;
    this.cells.clear();
  }
}
