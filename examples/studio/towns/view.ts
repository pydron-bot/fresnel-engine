import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { landmark } from '../../../src/experimental/buildings/landmarks';
import { registerPosition } from '../../room-study/fifties';
import { interior } from '../../room-study/interior';
import { roomFloor, windowLight } from '../../room-study/shell';
import { roomPlan, fitRoom } from './room';
import { districtSteps } from '../../../src/experimental/buildings/district';
import { buildStreetHouse } from '../../../src/experimental/buildings/street';
import { inSteps } from '../../../src/core/steps';
import { studio } from '../designerRenderer';
import { bounds, recipe, type Plan, type House } from './plan';
import type { MapFile } from '../../curbside-city/workshop/mapFile';

export type RoomAngle = 'Inside' | 'Door' | 'Outside' | 'Till';
function front(h: House) {
  const { left, width } = fitRoom(h.room!, h.kind);
  const { entry, height } = roomPlan(h.room!);
  return { left, width, height, door: left + entry.x };
}

/** One draw for the waterfront, road paint, aprons and trees. */
export function ground(p: Plan, map: MapFile) {
  const pos: number[] = [],
    rgb: number[] = [],
    color = new T.Color();
  const box = new T.BoxGeometry().toNonIndexed(),
    ball = new T.IcosahedronGeometry(1);
  function shape(x: number, y: number, z: number, w: number, h: number, d: number, c: number, g = box) {
    const v = g.attributes.position;
    color.setHex(c);
    for (let i = 0; i < v.count; i++) {
      pos.push(x + w * v.getX(i), y + h * v.getY(i), z + d * v.getZ(i));
      rgb.push(color.r, color.g, color.b);
    }
  }
  const mid = (p.top + p.bottom) / 2;
  shape(0, -2.5, mid, 2300, 1, 2300, 0x328da1);
  shape(0, -1, mid, 2 * p.half, 2, p.bottom - p.top, 0x94ae71);
  for (const dock of map.piers) {
    shape(dock.x - dock.length / 2, 0.04, dock.z, dock.length, 0.5, dock.width, 0xb59273);
    for (let i = 1; i < dock.length; i += 5)
      for (const s of [-1, 1]) shape(dock.x - i, -0.5, dock.z + s * 2.8, 0.36, 2.7, 0.36, 0x59483d);
  }
  for (const r of p.roads) {
    const x = (r.a[0] + r.b[0]) / 2,
      z = (r.a[1] + r.b[1]) / 2;
    const dx = Math.abs(r.b[0] - r.a[0]),
      dz = Math.abs(r.b[1] - r.a[1]);
    const w = r.width;
    shape(x, 0, z, dx + w + 3, 0.08, dz + w + 3, 0xdacdb4);
    shape(x, 0.05, z, dx + w, 0.03, dz + w, 0x505763);
    for (let i = 9; i < dx + dz - 7; i += 6) {
      const cx = Math.min(r.a[0], r.b[0]) + (dx ? i : 0),
        cz = Math.min(r.a[1], r.b[1]) + (dz ? i : 0);
      shape(cx, 0.07, cz, dx ? 3 : 0.17, 0.02, dz ? 3 : 0.17, 0xffdf97);
    }
  }
  for (const h of p.houses) {
    const { w, d } = bounds(h);
    const margin = h.kind === 'fuel' || h.kind === 'motel' ? 5 : 1.3;
    shape(h.x, 0.02, h.z, w + margin, 0.06, d + margin, 0xc7b59a);
    const a = (h.turn * Math.PI) / 2;
    for (let i = 1; i < 15; i++) {
      const x = h.x + Math.round(Math.sin(a)) * i,
        z = h.z + Math.round(Math.cos(a)) * i;
      if (
        p.roads.some(
          (r) =>
            Math.abs(x - (r.a[0] + r.b[0]) / 2) < (Math.abs(r.b[0] - r.a[0]) + r.width + 2) / 2 &&
            Math.abs(z - (r.a[1] + r.b[1]) / 2) < (Math.abs(r.b[1] - r.a[1]) + r.width + 2) / 2,
        )
      ) {
        shape(
          (x + h.x) / 2,
          0.01,
          (z + h.z) / 2,
          Math.abs(x - h.x) + 1.8,
          0.04,
          Math.abs(z - h.z) + 1.8,
          0xded0ba,
        );
        break;
      }
    }
  }
  for (const { x, z } of map.props) {
    const y = 3.6 + Math.sin(x) * 0.75;
    shape(x, y / 2, z, 0.42, y, 0.42, 0x725641);
    shape(x, y + 0.6, z, 2.3, 2.8, 2.4, 0x377450, ball);
    shape(x + 0.45, y + 1.4, z + 0.35, 2, 2, 2, 0x77a74a, ball);
  }
  box.dispose();
  ball.dispose();
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
  g.computeVertexNormals();
  const m = new T.Mesh(g, new T.MeshLambertMaterial({ vertexColors: true }));
  m.receiveShadow = m.castShadow = true;
  return m;
}

export async function townView(host: HTMLElement) {
  const renderer = await studio();
  const phone = matchMedia('(pointer:coarse)').matches;
  host.dataset.backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend
    ? 'WebGPU'
    : 'WebGL 2';
  renderer.setPixelRatio(Math.min(devicePixelRatio, phone ? 1.25 : 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  host.prepend(renderer.domElement);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(46, 1, 0.25, 1600);
  scene.background = new T.Color(0xb5dcf4);
  scene.fog = new T.Fog(0xcbe2e2, 94, 450);
  const sun = new T.DirectionalLight(0xffe3c2, 2.05);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(phone ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -64, right: 64, top: 64, bottom: -64, far: 360 });
  sun.shadow.normalBias = 0.055;
  scene.add(sun, sun.target, new T.HemisphereLight(0xe3f1ff, 0xb9a085, 1.65));
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enablePan = false;
  orbit.minDistance = 7;
  orbit.maxDistance = 670;
  orbit.maxPolarAngle = Math.PI * 0.485;
  type Block = NonNullable<Awaited<ReturnType<typeof build>>>;
  const blocks = new Map<number, { key: string; block: Block }>();
  let land: ReturnType<typeof ground> | undefined,
    revision = 0,
    frame = 0;
  function draw() {
    frame = 0;
    if (!land || host.dataset.busy) return;
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h) return;
    if (
      renderer.domElement.clientWidth !== w ||
      renderer.domElement.clientHeight !== h ||
      camera.aspect !== w / h
    ) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    const high = camera.position.y > 90;
    scene.fog = new T.Fog(0xcbe2e2, high ? 500 : 94, high ? 1300 : 450);
    for (const { block } of blocks.values()) block.update(camera, high ? 2 : undefined);
    renderer.render(scene, camera);
    host.dataset.ready = String(revision);
    host.dataset.calls = String(renderer.info.render.drawCalls);
    host.dataset.triangles = String(renderer.info.render.triangles);
  }
  const redraw = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };
  new ResizeObserver(redraw).observe(host);
  orbit.addEventListener('change', redraw);
  // Show the selected shop name at sign-writing resolution even on the
  // small phone atlas. Reuse one canvas when the selection changes.
  const panel = document.createElement('canvas');
  panel.width = 512;
  panel.height = 64;
  const ink = panel.getContext('2d')!,
    sheet = new T.CanvasTexture(panel);
  sheet.colorSpace = T.SRGBColorSpace;
  const sign = new T.Mesh(new T.PlaneGeometry(8, 0.9), new T.MeshBasicMaterial({ map: sheet }));
  scene.add(sign);
  let active: { house: House; look: (angle: RoomAngle) => void; dispose: () => void } | undefined;
  function perspective(fov: number, near: number, min: number, polar: number) {
    camera.fov = fov;
    camera.near = near;
    camera.updateProjectionMatrix();
    orbit.minDistance = min;
    orbit.maxPolarAngle = polar;
  }
  function enter(h: House, angle: RoomAngle) {
    const r = h.room!,
      p = roomPlan(r),
      { left, depth } = fitRoom(r, h.kind);
    if (!scene.environment) windowLight(scene);
    const room = interior(p, phone, 'town', r.style);
    const floor = roomFloor();
    floor.paint(p);
    const mat = floor.surface.material;
    mat.color.setHex(r.style === 'Indigo' ? 0xc6d7ff : r.style === 'Cherry' ? 0xffcfb5 : 0xffffff);
    const a = (h.turn * Math.PI) / 2,
      c = Math.cos(a),
      s = Math.sin(a);
    const root = room.group;
    root.position.set(h.x + c * left + (s * depth) / 2, 0.095, h.z - s * left + (c * depth) / 2);
    root.rotation.y = a;
    root.add(floor.surface);
    scene.add(root);
    const dispose = () => {
      mat.map?.dispose();
      mat.dispose();
      room.dispose();
      delete host.dataset.interior;
    };
    host.dataset.interior = h.id;
    function look(angle: RoomAngle) {
      perspective(70, 0.035, 0.08, Math.PI * 0.9);
      const at = (x: number, y: number, z: number) => root.localToWorld(new T.Vector3(x, y, -z));
      const door = p.entry.x,
        mid = p.width / 2,
        back = p.rooms[0].bounds.d;
      const till = angle === 'Till' ? registerPosition(p) : undefined;
      if (till) {
        const side = till.facing.endsWith('x');
        const sign = till.facing === '-x' ? -1 : 1;
        camera.position.copy(at(till.x + (side ? sign * 1.28 : -0.48), 1.62, till.z - (side ? 0.45 : 1.28)));
        orbit.target.copy(at(till.x, 1.2, till.z));
      } else if (angle === 'Door') {
        camera.position.copy(at(door, 1.58, -3.4));
        orbit.target.copy(at(door, 1.38, 1));
      } else if (angle === 'Outside') {
        camera.position.copy(at(mid, 1.52, r.style === 'Fifties' ? 2.15 : back * 0.7));
        orbit.target.copy(at(door, 1.48, -1));
      } else {
        camera.position.copy(at(door, 1.56, 0.56));
        orbit.target.copy(at(p.kind === 'diner' ? mid * 2 - door : mid, 1.21, back * 0.57));
      }
      sign.visible = false;
      sun.target.position.copy(orbit.target);
      sun.position.copy(orbit.target).add(new T.Vector3(-65, 94, 47));
      orbit.update();
      redraw();
    }
    active = { house: h, dispose, look };
    look(angle);
  }
  function focus(p: Plan, h?: House) {
    perspective(46, 0.25, 7, Math.PI * 0.485);
    sign.visible = h?.kind === 'shop';
    if (h && sign.visible) {
      const { storey, depth } = recipe(h);
      const angle = (h.turn * Math.PI) / 2;
      sign.rotation.y = angle;
      sign.position.set(
        h.x + Math.sin(angle) * (depth / 2 + 0.24),
        storey - 0.14,
        h.z + Math.cos(angle) * (depth / 2 + 0.24),
      );
      ink.fillStyle = '#142936';
      ink.fillRect(0, 0, 512, 64);
      ink.fillStyle = '#fff3d0';
      ink.font = 'bold 40px sans-serif';
      ink.textAlign = 'center';
      ink.fillText(h.sign, 256, 46, 478);
      sheet.needsUpdate = true;
    }
    if (h) {
      const a = (h.turn * Math.PI) / 2,
        dist = Math.max(23, bounds(h).w * 1.35, bounds(h).d * 1.35);
      orbit.target.set(h.x, 3, h.z);
      camera.position.set(h.x + Math.sin(a + 0.38) * dist, 4 + 0.17 * dist, h.z + Math.cos(a + 0.38) * dist);
    } else {
      orbit.target.set(0, 0, (p.top + p.bottom) / 2);
      camera.position
        .copy(orbit.target)
        .add(new T.Vector3(125, 330, 180).multiplyScalar(Math.max(1, 1.1 / camera.aspect)));
    }
    sun.target.position.copy(orbit.target);
    sun.position.copy(orbit.target).add(new T.Vector3(-65, 94, 47));
    orbit.update();
    redraw();
  }
  async function build(houses: House[], id: number, open?: House) {
    const sites = houses.map((h) => ({
      x: h.x,
      z: h.z,
      y: 0.055,
      turn: (h.turn * Math.PI) / 2,
      building: open === h ? landmark(recipe(h), front(h)) : buildStreetHouse(recipe(h)),
    }));
    let then = performance.now();
    const stale = Symbol();
    try {
      return await inSteps(districtSteps(sites, 13, { atlasSide: 768, prioritizeFronts: true }), () => {
        if (revision !== id) throw stale;
        if (performance.now() - then > 14)
          return new Promise<void>((done) =>
            requestAnimationFrame(() => {
              then = performance.now();
              done();
            }),
          );
      });
    } catch (e) {
      if (e !== stale) throw e;
    }
  }
  return {
    focus,
    async replace(p: Plan, m: MapFile, h?: House, angle?: RoomAngle) {
      const open = angle && h?.room ? h : undefined;
      const id = ++revision;
      if (
        !host.dataset.busy &&
        active &&
        open &&
        angle &&
        active.house.room === open.room &&
        active.house.id === open.id
      ) {
        host.dataset.rebuilt = '0';
        active.look(angle);
        return;
      }
      host.dataset.busy = 'true';
      // Group by permanent parcel number, never by drawing order. An edit
      // repaints one 768 px tile of at most seven, under one 2048² sheet.
      const groups = new Map<number, House[]>();
      for (const house of p.houses) {
        const tile = Math.floor(Number(house.id.slice(3)) / 8);
        const group = groups.get(tile) ?? [];
        group.push(house);
        groups.set(tile, group);
      }
      let rebuilt = 0;
      for (const [i, old] of blocks)
        if (!groups.has(i)) {
          old.block.dispose();
          blocks.delete(i);
        }
      for (const [i, list] of groups) {
        const key = JSON.stringify(
          list
            .sort((a, b) => a.id.localeCompare(b.id))
            .map((h) => ({ ...h, room: h.room && [h.room.size, h === open ? front(h) : null] })),
        );
        if (blocks.get(i)?.key === key) continue;
        const block = await build(list, id, open);
        if (id !== revision || !block) {
          block?.dispose();
          return;
        }
        blocks.get(i)?.block.dispose();
        blocks.set(i, { key, block });
        block.mesh.castShadow = block.mesh.receiveShadow = true;
        scene.add(block.mesh);
        rebuilt++;
      }
      host.dataset.rebuilt = String(rebuilt);
      if (land) {
        land.removeFromParent();
        land.dispatchEvent({ type: 'dispose' } as never);
        land.geometry.dispose();
        land.material.dispose();
      }
      land = ground(p, m);
      scene.add(land);
      delete host.dataset.busy;
      active?.dispose();
      active = undefined;
      if (open && angle) enter(open, angle);
      else focus(p, h);
    },
  };
}
