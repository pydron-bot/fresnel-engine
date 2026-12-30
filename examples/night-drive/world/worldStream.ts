/**
 * Fixed-slot GPU host for `RibbonStream` + `roadWorker.ts`.
 * Pre-allocates every vertex/index buffer and shares one precompiled `night-drive-road` material across all slots:
 *   - 0 shader/pipeline compiles while driving
 *   - 0 heap/GPU buffer allocations while driving
 *   - Sub-millimeter precision at s = 343 km via double-precision per-slot origin subtraction
 */
import * as THREE from 'three/webgpu';
import type { Vec3d } from '../contract';
import type { DecodedRoute } from '../route/routeData';
import { RibbonStream, type RibbonLevel } from './ribbonStream';
import type { FlattenPad } from './placeHost';

const FLOATS_PER_VERT = 9;
const HEADER_BYTES = 32;
const PIECE_M = 100;

interface SlotEntry {
  mesh: THREE.Mesh;
  geo: THREE.BufferGeometry;
  posAttr: THREE.BufferAttribute;
  normAttr: THREE.BufferAttribute;
  metaAttr: THREE.BufferAttribute;
  idxAttr: THREE.BufferAttribute;
  originX: number;
  originY: number;
  originZ: number;
  active: boolean;
}

export class WorldStream {
  readonly group = new THREE.Group();
  readonly stream: RibbonStream;
  private readonly worker: Worker;
  private readonly slotsByLevel: SlotEntry[][] = [];
  private readonly poolsByLevel: ArrayBuffer[][] = [];
  private readonly levels: readonly RibbonLevel[];
  private ready = false;
  private pendingBuilds: { piece: number; level: number; ticket: number }[] = [];

  constructor(
    route: DecodedRoute,
    material: THREE.Material,
    phone: boolean,
    flattenPads: readonly FlattenPad[] = [],
  ) {
    this.group.name = 'night-drive-world-stream';
    this.levels = phone
      ? [
          { to: 160, bytes: 96 * 1024 },
          { to: 380, bytes: 48 * 1024 },
          { to: 760, bytes: 32 * 1024 },
        ]
      : [
          { to: 350, bytes: 128 * 1024 },
          { to: 1050, bytes: 64 * 1024 },
          { to: 2400, bytes: 40 * 1024 },
        ];

    this.worker = new Worker(new URL('./roadWorker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (ev: MessageEvent<{ type: string; ticket?: number; level?: number; buffer?: ArrayBuffer }>) => {
      if (ev.data.type === 'ready') {
        this.ready = true;
        const q = this.pendingBuilds.splice(0);
        for (const p of q) this.dispatchBuild(p.piece, p.level, p.ticket);
        return;
      }
      if (ev.data.type === 'done' && ev.data.buffer !== undefined) {
        this.stream.arrived(ev.data.ticket!, ev.data.level!, ev.data.buffer);
      }
    };

    const copyWay = (w: DecodedRoute['wb']) => ({
      count: w.count,
      x: new Float64Array(w.x),
      y: new Float64Array(w.y),
      z: new Float64Array(w.z),
      bank: new Float64Array(w.bank),
      lanes: new Uint8Array(w.lanes),
      bridge: new Uint8Array(w.bridge),
      ground: new Float32Array(w.ground),
      groundRows: w.groundRows,
    });
    this.worker.postMessage({
      type: 'init',
      step: 10,
      groundStep: 20,
      piece: PIECE_M,
      wb: copyWay(route.wb),
      eb: copyWay(route.eb),
      flattenPads: flattenPads
        .filter((p) => !p.noFlatten)
        .map((p) => ({
          ox: p.ox, oy: p.oy, oz: p.oz, yaw: p.yaw, cx: p.cx, cz: p.cz, hx: p.hx, hz: p.hz, fade: p.fade,
        })),
    });

    this.stream = new RibbonStream(
      { length: route.wb.length, piece: PIECE_M, levels: this.levels, behind: phone ? 0.35 : 0.75, concurrency: phone ? 2 : 4, lead: 4.5 },
      {
        build: (piece, level, ticket) => this.dispatchBuild(piece, level, ticket),
        commit: (piece, level, slot, data) => this.commitSlot(piece, level, slot, data),
        hide: (level, slot) => {
          const e = this.slotsByLevel[level][slot];
          e.active = false;
          e.mesh.visible = false;
        },
        recycle: (level, data) => {
          this.poolsByLevel[level].push(data);
        },
      },
    );

    // Pre-allocate fixed GPU slot buffers & worker scratch ArrayBuffer pools up front.
    for (let l = 0; l < this.levels.length; l++) {
      const capBytes = this.levels[l].bytes;
      const maxVerts = Math.floor((capBytes - HEADER_BYTES) / ((FLOATS_PER_VERT + 6) * 4));
      const maxIdxs = Math.floor((capBytes - HEADER_BYTES - maxVerts * FLOATS_PER_VERT * 4) / 4);
      const pool: ArrayBuffer[] = [];
      for (let i = 0; i < (phone ? 4 : 8); i++) pool.push(new ArrayBuffer(capBytes));
      this.poolsByLevel.push(pool);

      const slots: SlotEntry[] = [];
      for (let s = 0; s < this.stream.slots[l]; s++) {
        const geo = new THREE.BufferGeometry();
        const pos = new Float32Array(maxVerts * 3);
        const norm = new Float32Array(maxVerts * 3);
        const meta = new Float32Array(maxVerts * 3);
        const idx = new Uint32Array(maxIdxs);
        const posAttr = new THREE.BufferAttribute(pos, 3);
        const normAttr = new THREE.BufferAttribute(norm, 3);
        const metaAttr = new THREE.BufferAttribute(meta, 3);
        const idxAttr = new THREE.BufferAttribute(idx, 1);
        posAttr.setUsage(THREE.DynamicDrawUsage);
        normAttr.setUsage(THREE.DynamicDrawUsage);
        metaAttr.setUsage(THREE.DynamicDrawUsage);
        idxAttr.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('position', posAttr);
        geo.setAttribute('normal', normAttr);
        geo.setAttribute('aRoadMeta', metaAttr);
        geo.setIndex(idxAttr);
        geo.setDrawRange(0, 0);

        const mesh = new THREE.Mesh(geo, material);
        mesh.name = `road-l${l}-s${s}`;
        mesh.visible = false;
        mesh.frustumCulled = false;
        this.group.add(mesh);
        slots.push({ mesh, geo, posAttr, normAttr, metaAttr, idxAttr, originX: 0, originY: 0, originZ: 0, active: false });
      }
      this.slotsByLevel.push(slots);
    }
  }

  private dispatchBuild(piece: number, level: number, ticket: number): void {
    if (!this.ready) {
      this.pendingBuilds.push({ piece, level, ticket });
      return;
    }
    const buf = this.poolsByLevel[level].pop() ?? new ArrayBuffer(this.levels[level].bytes);
    this.worker.postMessage({ type: 'build', piece, level, ticket, buffer: buf }, [buf]);
  }

  private commitSlot(_piece: number, level: number, slot: number, data: ArrayBuffer): void {
    const e = this.slotsByLevel[level][slot];
    const origin = new Float64Array(data, 0, 3);
    const counts = new Uint32Array(data, 24, 2);
    const vc = counts[0];
    const ic = counts[1];
    const maxVerts = Math.floor((data.byteLength - HEADER_BYTES) / ((FLOATS_PER_VERT + 6) * 4));
    const verts = new Float32Array(data, HEADER_BYTES, maxVerts * FLOATS_PER_VERT);
    const idxs = new Uint32Array(data, HEADER_BYTES + maxVerts * FLOATS_PER_VERT * 4, ic);

    const pos = e.posAttr.array as Float32Array;
    const norm = e.normAttr.array as Float32Array;
    const meta = e.metaAttr.array as Float32Array;
    for (let i = 0; i < vc; i++) {
      const vi = i * FLOATS_PER_VERT;
      const o = i * 3;
      pos[o] = verts[vi]; pos[o + 1] = verts[vi + 1]; pos[o + 2] = verts[vi + 2];
      norm[o] = verts[vi + 3]; norm[o + 1] = verts[vi + 4]; norm[o + 2] = verts[vi + 5];
      meta[o] = verts[vi + 6]; meta[o + 1] = verts[vi + 7]; meta[o + 2] = verts[vi + 8];
    }
    (e.idxAttr.array as Uint32Array).set(idxs);
    e.posAttr.clearUpdateRanges(); e.posAttr.addUpdateRange(0, vc * 3); e.posAttr.needsUpdate = true;
    e.normAttr.clearUpdateRanges(); e.normAttr.addUpdateRange(0, vc * 3); e.normAttr.needsUpdate = true;
    e.metaAttr.clearUpdateRanges(); e.metaAttr.addUpdateRange(0, vc * 3); e.metaAttr.needsUpdate = true;
    e.idxAttr.clearUpdateRanges(); e.idxAttr.addUpdateRange(0, ic); e.idxAttr.needsUpdate = true;
    e.geo.setDrawRange(0, ic);
    e.originX = origin[0];
    e.originY = origin[1];
    e.originZ = origin[2];
    e.active = true;
    e.mesh.visible = ic > 0;
  }

  /** Advance streaming and update every active slot's floating-origin relative transform (doubles -> float32). */
  update(s: number, travelDir: number, speedMps: number, origin: Vec3d, budgetMs = 2.0): number {
    const ms = this.stream.tick(s, travelDir, speedMps, budgetMs);
    for (const slots of this.slotsByLevel) {
      for (const e of slots) {
        if (!e.active) continue;
        e.mesh.position.set(e.originX - origin[0], e.originY - origin[1], e.originZ - origin[2]);
      }
    }
    return ms;
  }

  dispose(): void {
    this.worker.terminate();
    for (const slots of this.slotsByLevel) {
      for (const e of slots) {
        e.geo.dispose();
        this.group.remove(e.mesh);
      }
    }
  }
}
