import * as THREE from 'three/webgpu';
import { gates } from './drivingCourse';
import { textureContext } from '../../src/core/paper';

/** Paint the full track once so road markings and wet asphalt share one draw. */
function track() {
  const sheet = document.createElement('canvas');
  sheet.width = 1024;
  sheet.height = 2048;
  const g = textureContext(sheet)!;
  g.scale(8, 8);
  g.translate(34, 220);
  g.fillStyle = '#819b61';
  g.fillRect(-34, -220, 128, 256);
  const stripe = (width: number, colour: string) => {
    g.beginPath();
    g.moveTo(0, 22);
    g.lineTo(0, -150);
    g.arc(30, -150, 30, Math.PI, Math.PI * 2);
    g.lineTo(60, 22);
    g.strokeStyle = colour;
    g.lineWidth = width;
    g.stroke();
  };
  stripe(25.6, '#f4efe0');
  g.setLineDash([2, 2]);
  stripe(25.6, '#ff5423');
  g.setLineDash([]);
  stripe(24, '#424952');
  g.fillStyle = '#456375';
  g.fillRect(48, -125, 24, 60);
  g.setLineDash([3, 4]);
  stripe(0.18, '#cad3d6');
  g.setLineDash([]);
  g.lineWidth = 0.32;
  g.strokeStyle = '#fff3d8';
  g.strokeRect(55, -7, 10, 14);
  g.fillStyle = '#ffd052';
  g.font = 'bold 2.6px sans-serif';
  g.textAlign = 'center';
  g.save();
  g.translate(60, 0);
  g.rotate(Math.PI);
  g.fillText('STOP', 0, 1);
  g.restore();
  for (let i = 0; i < 24; i++) {
    g.fillStyle = i % 2 ? '#fafafa' : '#1c2026';
    g.fillRect(i - 12, -7, 1, 1);
    g.fillRect(i - 12, -6, 1, 1);
  }
  const texture = new THREE.CanvasTexture(sheet);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(128, 256), new THREE.MeshStandardMaterial({ map: texture }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(30, 0, -92);
  return mesh;
}

export function buildCourse(scene: THREE.Scene) {
  scene.background = new THREE.Color(0x8acdfa);
  scene.fog = new THREE.FogExp2(0xc4e4fa, 0.004);
  const sun = new THREE.DirectionalLight(0xffedcd, 2.05);
  sun.position.set(-5, 8, -3);
  scene.add(new THREE.HemisphereLight(0xd4efff, 0xb6a087, 1.65), sun, track());
  const turf = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.MeshStandardMaterial({ color: 0x819b61 }));
  turf.rotation.x = -Math.PI / 2;
  turf.position.y = -0.04;
  scene.add(turf);
  const matrix = new THREE.Object3D();
  const batch = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 700);
  let n = 0;
  function box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, yaw = 0) {
    matrix.position.set(x, y, z);
    matrix.scale.set(w, h, d);
    matrix.rotation.y = yaw;
    matrix.updateMatrix();
    batch.setMatrixAt(n, matrix.matrix);
    batch.setColorAt(n++, new THREE.Color(color));
  }
  for (let i = 0; i < 58; i++) {
    for (const x of [-15, 15, 45, 75]) {
      box(x, 0.33, 20 - i * 3, 0.62, 0.66, 2.97, i % 6 < 3 ? 0xf4f6ef : 0x163447);
    }
  }
  for (let i = 0; i < 60; i++) {
    const a = (Math.PI * (i + 0.5)) / 60;
    box(30 - 45 * Math.cos(a), 0.48, -150 - 45 * Math.sin(a), 0.65, 0.96, 2.34, i % 6 < 3 ? 0xff5722 : 0xfff6d5, -a);
  }
  // Trackside pit garages, glass control tower, and windbreaks.
  for (let i = 0; i < 9; i++) {
    const z = -16 - i * 10;
    box(30, 2.8, z, 17, 5.6, 9.9, 0xced3cf);
    box(30, 2, z, 17.1, 4, 8, 0x364957);
    box(30, 5.5, z, 19, 0.65, 10, 0xff5722);
  }
  box(30, 10, -108, 11, 20, 10, 0xf3eee1);
  for (const y of [14, 18]) box(30, y, -108, 14, 2.9, 14, 0x19384c);
  box(30, 20, -108, 16, 0.85, 16, 0xff5722);
  for (let i = 0; i < 65; i++) {
    const x = i % 2 ? -29 : 89,
      z = 26 - i * 3.6;
    const h = 4 + 3 * Math.sin(i * 9);
    box(x, h / 2, z, 0.6, h, 0.6, 0x51362a);
    box(x, h, z, 4, 5, 4, i % 3 ? 0x276455 : 0x398456, i);
  }
  for (let i = 0; i < gates.length; i++) {
    const p = gates[i],
      before = gates[i - 1] ?? { x: 0, z: 0 },
      after = gates[i + 1] ?? p;
    const yaw = Math.atan2(after.x - before.x, after.z - before.z);
    for (const side of [-5, 5]) {
      const x = p.x + Math.cos(yaw) * side,
        z = p.z - Math.sin(yaw) * side;
      box(x, 0.55, z, 0.48, 1.1, 0.48, 0xff5022);
      box(x, 0.8, z, 0.5, 0.22, 0.5, 0xfff6ec);
    }
  }
  batch.count = n;
  scene.add(batch);
  const hills = new THREE.InstancedMesh(
    new THREE.ConeGeometry(1, 1, 7),
    new THREE.MeshStandardMaterial({ color: 0x446477 }),
    38,
  );
  for (let i = 0; i < hills.count; i++) {
    const a = (i * 2 * Math.PI) / hills.count;
    matrix.position.set(30 + 184 * Math.sin(a), 0, -92 + 228 * Math.cos(a));
    matrix.scale.set(64, 70 + 45 * Math.cos(i * 37), 68);
    matrix.updateMatrix();
    hills.setMatrixAt(i, matrix.matrix);
  }
  scene.add(hills);
  const hoop = new THREE.Mesh(
    new THREE.TorusGeometry(5, 0.23, 6, 48),
    new THREE.MeshBasicMaterial({ color: 0x28faff, fog: false }),
  );
  scene.add(hoop);
  return { hoop, sunDir: sun.position.clone().normalize(), sunColor: sun.color };
}
