import * as T from 'three/webgpu';
import { nightfall } from '../tethered/src/sim/map';
import type { Route } from './tracks';
import { placeFor } from '../curbside-city/places/index';
import { boards, fitRegion, mapCanvas, roofs } from './regions';

/** Orthographic diorama. All measurements on the board and all tracks use metres. */
export function makeBoard(route: Route) {
  const { city, track } = route;
  const scene = new T.Scene();
  const light = new T.DirectionalLight(0xa2d7ff, 2.25);
  light.position.set(3, 8, 4);
  scene.add(new T.HemisphereLight(0xb7d8ff, 0x293447, 1.45), light);
  const region = route.city && boards[route.map] ? route.map : null;
  const blocks: {
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    d: number;
    colour: number;
    yaw: number;
  }[] = [];
  function box(x: number, z: number, w: number, d: number, h: number, colour: number, base = 0, yaw = 0) {
    blocks.push({ x, y: base + h / 2, z, w, h, d, colour, yaw });
  }
  const path = track.toJSON();
  const bounds = new T.Box3();
  for (let i = 0; i < path.length; i += 4)
    bounds.expandByPoint(new T.Vector3(path[i + 1] / 100, 0, path[i + 2] / 100));
  if (route.start) bounds.expandByPoint(new T.Vector3(route.start[0], 0, route.start[1]));
  const gates = route.gates ?? nightfall().relays!.map((p) => [p.x, p.z]);
  for (const [x, z] of gates) bounds.expandByPoint(new T.Vector3(x, 0, z));
  if (!city) bounds.union(new T.Box3(new T.Vector3(-43, 0, -35), new T.Vector3(43, 0, 35)));
  const focus = bounds.getCenter(new T.Vector3());
  const size = bounds.getSize(new T.Vector3());
  const extent = Math.max(size.x, size.z, 20);
  const ratio = region ? Math.max(4, Math.min(12, extent / 75)) : city ? 5 : 1;
  const half = extent / 2 + ratio * 6;
  const halfX = region ? Math.max(size.x / 2, 75) + ratio * 8 : half;
  const halfZ = region ? Math.max(size.z / 2, 75) + ratio * 8 : half;
  box(focus.x, focus.z, 2 * halfX, 2 * halfZ, ratio * 2.5, 0x172c40, -ratio * 2.65);
  box(focus.x, focus.z, 2 * halfX - 0.5 * ratio, 2 * halfZ - 0.5 * ratio, 0.16 * ratio, 0x33738a, -ratio * 2.68);
  let texture: T.CanvasTexture | undefined;
  if (region) {
    const w = 2 * halfX - 0.8 * ratio,
      d = 2 * halfZ - 0.8 * ratio;
    texture = new T.CanvasTexture(mapCanvas(region, focus.x, focus.z, w, d));
    texture.colorSpace = T.SRGBColorSpace;
    const ground = new T.Mesh(new T.PlaneGeometry(w, d), new T.MeshBasicMaterial({ map: texture }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(focus.x, 0, focus.z);
    scene.add(ground);
    for (const [x, z, width, depth, height, degrees] of roofs(region)) {
      const margin = Math.hypot(width, depth) / 2;
      if (Math.abs(x - focus.x) + margin > w / 2 || Math.abs(z - focus.z) + margin > d / 2) continue;
      const angle = (degrees * Math.PI) / 180;
      box(x, z, width, depth, height, 0x4e667c, 0, angle);
      box(
        x,
        z,
        width + 0.5,
        depth + 0.5,
        0.65,
        placeFor(region).board.roof,
        height,
        angle,
      );
    }
  } else {
    box(focus.x, focus.z, 2 * half - 0.8 * ratio, 2 * half - 0.8 * ratio, 0.18 * ratio, 0x223e54, -ratio * 0.18);
    const spacing = city ? 64 : 5;
    for (let k = -Math.ceil(extent / spacing); k <= Math.ceil(extent / spacing); k++) {
      const px = Math.round(focus.x / spacing) * spacing + spacing * k,
        pz = Math.round(focus.z / spacing) * spacing + spacing * k;
      const stripe = city ? 13 : 0.06;
      if (Math.abs(px - focus.x) < half) box(px, focus.z, stripe, 2 * half, 0.045, 0x38637a);
      if (Math.abs(pz - focus.z) < half) box(focus.x, pz, 2 * half, stripe, 0.055, 0x38637a);
    }
    if (city) {
      // Stylized block masses follow the City's 64 m grid. Leave intersections clear.
      // Limit geometry to the authored blocks even if a stored track strays far offshore.
      const start = (centre: number) => Math.max(-512, Math.ceil((centre - half) / 64) * 64);
      const end = (centre: number) => Math.min(512, centre + half);
      for (let x = start(focus.x); x + 64 <= end(focus.x); x += 64)
        for (let z = start(focus.z); z + 64 <= end(focus.z); z += 64) {
          box(x + 32, z + 32, 48, 48, 1.9, 0x406584);
          for (const i of [20, 43])
            for (const j of [20, 43]) {
              const h = 5 + Math.abs(Math.sin(x * 5 + z * 3 + i * j + x * j)) ** 4 * 26;
              box(x + i, z + j, 19, 18, h, 0x264862, 2);
              box(x + i, z + j, 19.4, 18.4, 1, h > 20 ? 0xff865e : 0x558eaf, h + 2);
              box(x + i, z + j, 11, 10, 2, 0x355973, h + 3);
            }
        }
    } else {
      for (const b of nightfall().boxes) {
        if (b.kind === 'floor') continue;
        const a = b.min,
          c = b.max,
          w = c.x - a.x,
          d = c.z - a.z;
        const high = c.y >= 10 ? 1.8 : c.y;
        box(
          a.x + w / 2,
          a.z + d / 2,
          w,
          d,
          high - a.y,
          b.team === 0 ? 0x3378b7 : b.team === 1 ? 0xb65d54 : 0x376580,
          a.y,
        );
        box(
          a.x + w / 2,
          a.z + d / 2,
          w,
          d,
          0.13,
          b.team === 0 ? 0x76c9ff : b.team === 1 ? 0xff9171 : 0x5e94af,
          high,
        );
      }
    }
  }
  const buildings = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshLambertMaterial(), blocks.length);
  const transform = new T.Object3D();
  blocks.forEach((b, i) => {
    transform.position.set(b.x, b.y, b.z);
    transform.scale.set(b.w, b.h, b.d);
    transform.rotation.y = b.yaw;
    transform.updateMatrix();
    buildings.setMatrixAt(i, transform.matrix);
    buildings.setColorAt(i, new T.Color(b.colour));
  });
  scene.add(buildings);
  const lineHeight = city ? 4 : 3.8;
  const sections: number[] = [];
  const pose = { x: 0, z: 0, yaw: 0 };
  for (let i = 4; i < path.length; i += 4) {
    const prev = i - 4;
    if (track.sample((path[prev] + path[i]) / 2000, pose))
      sections.push(
        path[prev + 1] / 100,
        lineHeight,
        path[prev + 2] / 100,
        path[i + 1] / 100,
        lineHeight,
        path[i + 2] / 100,
      );
  }
  const ribbon = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(sections, 3));
  const line = new T.LineSegments(
    ribbon,
    new T.LineBasicMaterial({ color: 0x7bffdd, depthTest: false, transparent: true, opacity: 0.9 }),
  );
  line.renderOrder = 2;
  scene.add(line);
  const pins = gates.map(([x, z]) => {
    const ring = new T.Mesh(
      new T.RingGeometry(region ? 1.65 * ratio : city ? 8 : 6.65, region ? 2.1 * ratio : city ? 10 : 7, 48),
      new T.MeshBasicMaterial({ color: 0x78ffda, side: T.DoubleSide }),
    );
    ring.position.set(x, 0.22, z);
    ring.rotation.x = -Math.PI / 2;
    scene.add(ring);
    return ring;
  });
  const cursor = new T.Group();
  scene.add(cursor);
  const arrow = new T.Mesh(
    new T.ConeGeometry(1.24 * ratio, 3.75 * ratio, 5),
    new T.MeshBasicMaterial({ color: 0xffc071, depthTest: false, transparent: true }),
  );
  arrow.rotation.x = Math.PI / 2;
  cursor.add(arrow);
  const outline = new T.Mesh(
    new T.RingGeometry(2.35 * ratio, 2.72 * ratio, 48),
    new T.MeshBasicMaterial({ color: 0xffedd5, side: T.DoubleSide, depthTest: false, transparent: true }),
  );
  outline.rotation.x = Math.PI / 2;
  cursor.add(outline);
  outline.renderOrder = arrow.renderOrder = 3;
  const ahead = { x: 0, z: 0, yaw: 0 };
  const target = new T.Vector3();
  function render(
    camera: T.OrthographicCamera,
    t: number,
    azimuth: number,
    plan: boolean,
    follow: boolean,
    aspect: number,
  ) {
    cursor.visible = track.sample(t, pose);
    if (cursor.visible) {
      cursor.position.set(pose.x, lineHeight + 0.5, pose.z);
      cursor.rotation.y = pose.yaw;
    }
    const relay = Math.floor(t / 30) % 3;
    if (!city)
      pins.forEach((ring, i) => {
        ring.material.color.setHex(i === relay ? 0x63ffdc : 0x538095);
      });
    const zoom = follow && cursor.visible;
    target.copy(zoom ? cursor.position : focus);
    const pitch = plan ? Math.PI / 2 - 0.0001 : aspect > 2 ? 0.56 : 0.8;
    const span = zoom
      ? ratio * 38
      : half * 2 * (plan ? 1.06 : Math.max(aspect > 2 ? 0.87 : 1.1, 1.43 / Math.max(1, aspect)));
    const fit = region ? fitRegion(halfX, halfZ, aspect, azimuth, pitch, plan) : null;
    const r = fit && !zoom ? fit.radius : span / 2 / Math.min(1, aspect);
    camera.far = Math.max(500, extent * 5);
    camera.left = -r * aspect;
    camera.right = r * aspect;
    camera.top = r;
    camera.bottom = -r;
    camera.position
      .setFromSphericalCoords(extent * 2.5, Math.PI / 2 - pitch, fit?.rotation ?? (plan ? 0 : azimuth))
      .add(target);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    if (!cursor.visible || !track.sample(t + 0.2, ahead)) return null;
    return Math.hypot(ahead.x - pose.x, ahead.z - pose.z) * 5;
  }
  function dispose() {
    texture?.dispose();
    scene.traverse((o) => {
      if (o instanceof T.Mesh || o instanceof T.LineSegments) {
        o.geometry.dispose();
        o.material.dispose();
        if (o instanceof T.InstancedMesh) o.dispose();
      }
    });
  }
  return { scene, render, dispose };
}
