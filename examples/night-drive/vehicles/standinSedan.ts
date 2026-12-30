/**
 * Job 125 stand-in sedan (exterior shell + driver-eye cabin frame, steering wheel, glowing gauges & lamps).
 * Full 60k–120k tri sedan interior & exterior replaces this in Job 128.
 */
import * as THREE from 'three/webgpu';
import { uExposure } from '../light/units';
import { makeCabinMaterial } from '../light/cabinLighting';
import { uniform } from 'three/tsl';

export interface StandinSedan {
  readonly root: THREE.Group;
  readonly eyeLocal: THREE.Vector3;
  readonly wheel: THREE.Object3D;
  setSpeed(mph: number, highBeam?: boolean): void;
  setBrake(on: boolean): void;
}

export function createStandinSedan(): StandinSedan {
  const root = new THREE.Group();
  root.name = 'standin-sedan';

  const bodyMat = makeCabinMaterial('standin-body', [0.025, 0.032, 0.048], 0.45, 36);
  const trimMat = makeCabinMaterial('standin-trim', [0.018, 0.020, 0.026], 0.30, 26);
  const dashMat = makeCabinMaterial('standin-dash', [0.024, 0.026, 0.032], 0.28, 24);
  const headMat = new THREE.MeshBasicNodeMaterial({ color: 0xffffff });
  headMat.colorNode = uniform(new THREE.Color(12, 11.4, 10.2)).mul(uExposure) as never;
  const tailMat = new THREE.MeshBasicNodeMaterial({ color: 0xff1111 });
  const uTail = uniform(new THREE.Color(2.2, 0.05, 0.03));
  tailMat.colorNode = uTail.mul(uExposure) as never;

  // Lower body shell (split around interior so driver-eye view sees clearly through windshield!)
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.56, 1.55), bodyMat);
  hood.position.set(0, 0.62, 1.48);
  root.add(hood);
  const trunk = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.62, 1.15), bodyMat);
  trunk.position.set(0, 0.66, -1.68);
  root.add(trunk);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.14, 2.55), trimMat);
  floor.position.set(0, 0.28, -0.10);
  root.add(floor);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.07, 1.65), bodyMat);
  roof.position.set(0, 1.38, -0.25);
  root.add(roof);
  // A-pillars flanking windshield
  for (const side of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.62, 0.09), trimMat);
    p.position.set(side * 0.72, 1.15, 0.72);
    p.rotation.x = 0.62;
    root.add(p);
  }
  // Wheels
  const wheelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.22, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  for (const [wx, wz] of [[-0.86, 1.38], [0.86, 1.38], [-0.86, -1.36], [0.86, -1.36]]) {
    const w = new THREE.Mesh(wheelGeo, trimMat);
    w.position.set(wx, 0.33, wz);
    root.add(w);
  }

  // Headlamps (+Z forward) & taillamps (-Z rear)
  for (const side of [-0.74, 0.74]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.11, 0.08), headMat);
    hl.position.set(side, 0.68, 2.24);
    root.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.09, 0.06), tailMat);
    tl.position.set(side, 0.78, -2.26);
    root.add(tl);
  }

  // Stand-in dashboard & glowing digital cluster
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.28, 0.42), dashMat);
  dash.position.set(0, 0.80, 0.62);
  root.add(dash);

  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 160;
  const ctx = cv.getContext('2d')!;
  const clusterTex = new THREE.CanvasTexture(cv);
  clusterTex.colorSpace = THREE.SRGBColorSpace;
  const drawCluster = (mph: number, highBeam = false) => {
    ctx.fillStyle = '#040812';
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = highBeam ? '#38bdf8' : '#60a5fa';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(140, 88, 56, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke();
    ctx.beginPath(); ctx.arc(372, 88, 56, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke();
    ctx.fillStyle = '#e0f2fe';
    ctx.font = 'bold 40px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(mph)), 140, 98);
    ctx.font = '14px sans-serif'; ctx.fillStyle = '#93c5fd';
    ctx.fillText('MPH', 140, 122);
    ctx.font = 'bold 26px sans-serif'; ctx.fillStyle = '#e0f2fe';
    ctx.fillText('I-44 W', 256, 86);
    ctx.font = '14px sans-serif'; ctx.fillStyle = highBeam ? '#38bdf8' : '#93c5fd';
    ctx.fillText(highBeam ? 'D · HIGH BEAM' : 'D · LOW BEAM', 256, 114);
    ctx.fillStyle = '#cbd5e1'; ctx.font = '24px sans-serif';
    ctx.fillText(((mph / 35) + 1.1).toFixed(1), 372, 96);
    ctx.font = '12px sans-serif'; ctx.fillStyle = '#93c5fd';
    ctx.fillText('kRPM', 372, 118);
    clusterTex.needsUpdate = true;
  };
  drawCluster(70, false);
  const clusterMat = new THREE.MeshBasicNodeMaterial({ map: clusterTex });
  clusterMat.colorNode = uniform(new THREE.Color(1, 1, 1)).mul(0.85) as never;
  const cluster = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.145), new THREE.MeshBasicNodeMaterial({ map: clusterTex }));
  cluster.position.set(0.36, 0.90, 0.40);
  cluster.rotation.y = Math.PI;
  root.add(cluster);

  // Steering wheel (left-hand drive)
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.018, 12, 28), trimMat);
  wheel.position.set(0.36, 0.85, 0.24);
  wheel.rotation.x = 0.24;
  root.add(wheel);

  return {
    root,
    eyeLocal: new THREE.Vector3(0.36, 1.16, -0.18),
    wheel,
    setSpeed: (mph: number, highBeam = false) => drawCluster(mph, highBeam),
    setBrake: (on: boolean) => { uTail.value.setRGB(on ? 28 : 2.4, on ? 0.4 : 0.05, on ? 0.2 : 0.03); },
  };
}
