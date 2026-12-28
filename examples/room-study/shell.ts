import * as T from 'three/webgpu';
import type { FloorPlan, Rectangle } from '../../src/experimental/buildings/rooms';

export function windowLight(scene: T.Scene) {
  // A small strip of soft window reflections keeps chrome legible on both backends.
  const sky = document.createElement('canvas');
  sky.width = 256;
  sky.height = 128;
  const env = sky.getContext('2d')!;
  env.fillStyle = '#544236';
  env.fillRect(0, 0, 256, 128);
  env.fillStyle = '#cab8a2';
  env.fillRect(0, 0, 256, 48);
  env.fillStyle = '#f8f9eb';
  for (let i = 0; i < 7; i++) env.fillRect(i * 17, 38, 14, 30);
  env.fillRect(158, 22, 80, 11);
  const windows = new T.CanvasTexture(sky);
  windows.colorSpace = T.SRGBColorSpace;
  windows.mapping = T.EquirectangularReflectionMapping;
  scene.environment = windows;
  scene.environmentIntensity = 0.46;
}

export function roomFloor() {
  const floor = document.createElement('canvas');
  const map = new T.CanvasTexture(floor);
  map.colorSpace = T.SRGBColorSpace;
  const surface = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map }));
  surface.rotation.x = -Math.PI / 2;

  function paint(p: FloorPlan) {
    // A GPU texture cannot change size in place when switching buildings.
    map.dispose();
    const scale = 48;
    floor.width = Math.ceil(scale * p.width);
    floor.height = Math.ceil(scale * p.depth);
    const c = floor.getContext('2d')!;
    const fill = (r: Rectangle, colour: string) => {
      c.fillStyle = colour;
      c.fillRect((r.x - r.w / 2) * scale, (p.depth - r.z - r.d / 2) * scale, r.w * scale, r.d * scale);
    };
    for (const a of p.rooms)
      fill(a.bounds, a.name.startsWith('Restroom') || a.name === 'Bathroom' ? '#b7c9c3' : '#d4bd99');
    if (p.kind === 'diner') {
      for (let x = 0; x < floor.width; x += 24)
        for (let y = 0; y < floor.height; y += 24) {
          c.fillStyle = (x + y) % 48 ? '#e3d4b5' : '#92ada4';
          c.fillRect(x, y, 23.5, 23.5);
        }
      const shine = c.createLinearGradient(0, floor.height, 0, floor.height - 160);
      shine.addColorStop(0, '#fff5c6b0');
      shine.addColorStop(1, '#fff1c000');
      c.fillStyle = shine;
      for (const a of p.windows.filter((a) => a.z === 0))
        c.fillRect((a.x - a.width * 0.5) * scale, floor.height - 160, a.width * scale, 160);
    }
    c.fillStyle = p.kind === 'diner' ? 'transparent' : '#765d4024';
    for (let i = 0; i < floor.width; i += 32) c.fillRect(i, 0, 1, floor.height);
    for (let i = 0; i < floor.height; i += 32) c.fillRect(0, i, floor.width, 1);
    c.shadowColor = '#21160788';
    c.shadowBlur = 13;
    for (const a of p.walls) fill(a, '#543e3270');
    for (const a of p.items) {
      if (a.kind === 'stool') {
        c.fillStyle = '#1d151177';
        c.beginPath();
        c.ellipse(a.x * scale, (p.depth - a.z) * scale, 13, 12, 0, 0, Math.PI * 2);
        c.fill();
      } else fill(a, '#35231589');
    }
    surface.scale.set(p.width, p.depth, 1);
    surface.position.set(p.width / 2, 0, -p.depth / 2);
    map.needsUpdate = true;
  }
  return { surface, paint };
}

export function roomShell(p: FloorPlan, box: (r: Rectangle, base: number, height: number, color: string) => void) {
  for (const r of p.rooms) {
    box(r.bounds, p.height, 0.1, '#f6ecda');
  }
  for (const r of p.walls) {
    const cuts = p.windows.filter((a) => a.z === r.z && Math.abs(a.x - r.x) < r.w / 2).sort((a, b) => a.x - b.x);
    let start = r.x - r.w / 2;
    const wall = (end: number) => {
      const wall = { ...r, x: (start + end) / 2, w: end - start };
      box(wall, 0, p.height, '#f8ecd4');
      box({ ...wall, w: wall.w + 0.012, d: r.d + 0.012 }, 0, 0.12, '#344d48');
    };
    for (const a of cuts) {
      wall(a.x - a.width / 2);
      const span = { ...r, x: a.x, w: a.width };
      box(span, 0, 0.92, '#f8ecd4');
      box(span, 2.23, p.height - 2.23, '#f8ecd4');
      box({ ...span, d: 0.2 }, 0.9, 0.04, '#366760');
      box({ ...span, w: 0.05 }, 0.92, 1.31, '#366760');
      start = a.x + a.width / 2;
    }
    wall(r.x + r.w / 2);
  }
  for (const a of p.doors) {
    box({ ...a, w: a.width, d: 0.12 }, 2.18, p.height - 2.18, '#f8ecd4');
    box({ ...a, w: a.width + 0.14, d: 0.18 }, 2.15, 0.08, '#315954');
    for (const sign of [-1, 1])
      box({ ...a, x: a.x + sign * (a.width / 2 + 0.035), w: 0.07, d: 0.16 }, 0, 2.18, '#315954');
  }
}
