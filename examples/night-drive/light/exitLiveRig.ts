/**
 * Job 160 — High/Ultra localized exit lighting showcase combining:
 *   - Job 153 (`src/experimental/manyShadows`): cached paged local-shadow atlas with PCSS soft shadows
 *     from exit lamp masts across concrete bollards & roadside signposts onto the exit apron.
 *   - Job 152 (`src/experimental/liveLight`): GPU Radiance Cascades baking live colored bounce from
 *     illuminated exit signs & motel/diner strips right onto the wet shoulder & verge.
 *
 * Strictly skipped on `phone` / `low` tiers so Phone preserves its picture and `<= 165 draws, <= 310k tris, 0 compiles`.
 */
import * as THREE from 'three/webgpu';
import {
  createGpuRadianceCascades, createLiveLightUniforms, makeLiveLitMaterial,
  type EmissiveSurface, type GpuRadianceCascades, type LiveLightUniformPack, type OccluderBox,
} from '../../../src/experimental/liveLight';
import {
  createManyShadowsSystem, type ManyShadowsSystem, type ShadowedLightDesc,
} from '../../../src/experimental/manyShadows';
import type { RouteService, Vec3d } from '../contract';

interface ExitSite {
  readonly id: '84' | '185';
  readonly s: number;
  readonly signColorA: [number, number, number];
  readonly signColorB: [number, number, number];
  readonly lampColor: [number, number, number];
  readonly label: string;
}

export class ExitLiveRig {
  readonly group = new THREE.Group();
  readonly shadowGroup = new THREE.Group();
  private readonly sites: ExitSite[];
  private readonly manyShadows: ManyShadowsSystem;
  private readonly llPack: LiveLightUniformPack;
  private readonly cascades: GpuRadianceCascades;
  private readonly signA: THREE.Mesh;
  private readonly signB: THREE.Mesh;
  private readonly giApron: THREE.Mesh;
  private readonly shadowApron: THREE.Mesh;
  private readonly activeLightRoot: THREE.Group;
  private readonly shadowScene = new THREE.Scene();
  private readonly shadowRoot = new THREE.Group();
  private readonly signTexs: Record<'84' | '185', [THREE.CanvasTexture, THREE.CanvasTexture]>;
  private activeId: '84' | '185' | null = null;
  private lastBakedS = -1e9;
  private readonly disposables: { dispose(): void }[] = [];

  constructor(service: RouteService) {
    this.group.name = 'night-drive-exit-live-fx';
    this.shadowGroup.name = 'night-drive-exit-shadow-casters';
    const [sMin, sMax] = service.range;
    const wbExits = service.exitsInRange(sMin, sMax).filter((e) => e.way === 'wb');
    const ex84 = wbExits.find((e) => String(e.number) === '84');
    const ex185 = wbExits.find((e) => String(e.number) === '185');
    const st84 = service.starts.find((st) => st.id === '84');
    const st185 = service.starts.find((st) => st.id === '185');
    this.sites = [
      {
        id: '84',
        s: (st84 ? st84.place.s : (ex84 ? ex84.s : 332_960)) + 34,
        signColorA: [1.0, 0.24, 0.56], // Retro Glimmerjack's neon rose-magenta
        signColorB: [1.0, 0.72, 0.18], // Warm vintage tungsten gold
        lampColor: [1.0, 0.78, 0.42],
        label: "Glimmerjack's Exit 84",
      },
      {
        id: '185',
        s: (st185 ? st185.place.s : (ex185 ? ex185.s : 171_000)) + 34,
        signColorA: [0.22, 0.92, 0.88], // Cool mercury cyan-teal
        signColorB: [1.0, 0.54, 0.18],  // Warm brick-town amber
        lampColor: [0.68, 0.96, 0.90],
        label: 'Rolla Exit 185',
      },
    ];

    this.manyShadows = createManyShadowsSystem('high');
    const dummyTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    dummyTex.needsUpdate = true;
    this.llPack = createLiveLightUniforms(dummyTex);
    this.cascades = createGpuRadianceCascades(this.llPack, 28);
    this.llPack.setCascadeTexture(this.cascades.texture);
    this.llPack.setMode('cascades');
    this.disposables.push(dummyTex, this.cascades, this.manyShadows);

    this.activeLightRoot = new THREE.Group();
    this.group.add(this.activeLightRoot);

    // Crisp CanvasTexture retro/town roadside signs (zero blank flat pastel rectangles!).
    const makeSignTex = (title: string, sub: string, bg: string, fg: string, border: string): THREE.CanvasTexture => {
      const c = document.createElement('canvas'); c.width = 512; c.height = 128;
      const g = c.getContext('2d')!;
      g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
      g.strokeStyle = border; g.lineWidth = 10; g.strokeRect(8, 8, 496, 112);
      g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = 'bold 46px system-ui, sans-serif'; g.fillText(title, 256, 52);
      g.font = '600 24px system-ui, sans-serif'; g.fillText(sub, 256, 94);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    };
    const sTex84A = makeSignTex("GLIMMERJACK'S", 'EXIT 84 · OPEN 24 HR', '#3a0e24', '#ff99cc', '#ff4f99');
    const sTex84B = makeSignTex('FUEL · DINER · ARCADE', 'TURN RIGHT AT RAMP', '#2a1c08', '#ffe08a', '#f5a623');
    const sTex185A = makeSignTex('ROLLA · EXIT 185', 'MO E · HISTORIC DOWNTOWN', '#08282b', '#8cfaf0', '#2ee6d8');
    const sTex185B = makeSignTex('MOTEL · CAFE · 24H', 'RIGHT LANE EXIT', '#2b1608', '#ffd08f', '#ff8c3a');
    this.signTexs = { '84': [sTex84A, sTex84B], '185': [sTex185A, sTex185B] };
    this.disposables.push(sTex84A, sTex84B, sTex185A, sTex185B);

    // Job 152 live-light wet shoulder apron receiving real colored Radiance Cascades bounce!
    const giGeo = new THREE.PlaneGeometry(14, 48);
    giGeo.rotateX(-Math.PI / 2);
    const giMat = makeLiveLitMaterial(this.llPack, {
      color: 0x3b424c,
      roughness: 0.36,
      metalness: 0.14,
      wetness: 0.72,
      gain: 4.2,
      name: 'nd-exit-live-light-apron',
    });
    giMat.transparent = true;
    giMat.opacity = 0.62;
    giMat.depthWrite = false;
    this.giApron = new THREE.Mesh(giGeo, giMat);
    this.giApron.position.set(-13.5, 0.04, 0);
    this.activeLightRoot.add(this.giApron);
    this.disposables.push(giGeo, giMat);

    // Job 153 many-shadows contact-hardening apron receiving cached soft PCSS lamp shadows!
    const shGeo = new THREE.PlaneGeometry(12, 42);
    shGeo.rotateX(-Math.PI / 2);
    const shMat = this.manyShadows.makeReceiverMaterial({
      color: 0x424a54,
      roughness: 0.50,
      metalness: 0.06,
      specular: 0.42,
      shininess: 38,
      ambient: [0.06, 0.08, 0.11],
    });
    shMat.transparent = true;
    shMat.opacity = 0.58;
    shMat.depthWrite = false;
    this.shadowApron = new THREE.Mesh(shGeo, shMat);
    this.shadowApron.position.set(-12.2, 0.05, -2);
    this.activeLightRoot.add(this.shadowApron);
    this.disposables.push(shGeo, shMat);

    // Illuminated roadside neon/signboard strips + support pylons + shadowed bollards (strictly on RIGHT shoulder!)
    const pylonGeo = new THREE.BoxGeometry(0.32, 6.2, 0.32);
    const pylonMat = new THREE.MeshStandardMaterial({ color: 0x2a303a, roughness: 0.6, metalness: 0.4 });
    const bollardGeo = new THREE.CylinderGeometry(0.18, 0.22, 1.35, 8);
    const bollardMat = new THREE.MeshStandardMaterial({ color: 0xd9a032, roughness: 0.55 });
    const sGeoA = new THREE.BoxGeometry(7.2, 1.75, 0.28);
    const sGeoB = new THREE.BoxGeometry(5.8, 1.25, 0.28);
    const sMatA = new THREE.MeshBasicMaterial({ map: sTex84A });
    const sMatB = new THREE.MeshBasicMaterial({ map: sTex84B });
    this.signA = new THREE.Mesh(sGeoA, sMatA);
    this.signA.position.set(-14.6, 5.2, 5.0);
    this.signA.rotation.y = Math.PI;
    this.signB = new THREE.Mesh(sGeoB, sMatB);
    this.signB.position.set(-14.6, 3.2, 5.0);
    this.signB.rotation.y = Math.PI;
    this.activeLightRoot.add(this.signA, this.signB);
    this.disposables.push(pylonGeo, pylonMat, bollardGeo, bollardMat, sGeoA, sGeoB, sMatA, sMatB);

    for (const px of [-17.4, -11.8]) {
      const p = new THREE.Mesh(pylonGeo, pylonMat);
      p.position.set(px, 3.1, 5.0);
      this.shadowGroup.add(p);
      const pc = new THREE.Mesh(pylonGeo, pylonMat);
      pc.position.copy(p.position);
      this.shadowRoot.add(pc);
    }
    for (const bz of [-10, -4, 2, 8, 14]) {
      const b = new THREE.Mesh(bollardGeo, bollardMat);
      b.position.set(-10.8, 0.68, bz);
      this.shadowGroup.add(b);
      const bc = new THREE.Mesh(bollardGeo, bollardMat);
      bc.position.copy(b.position);
      this.shadowRoot.add(bc);
    }
    this.activeLightRoot.add(this.shadowGroup);
    this.shadowScene.add(this.shadowRoot);
    this.group.visible = false;
  }

  get activeExitId(): '84' | '185' | null {
    return this.activeId;
  }

  get shadowTilesCached(): number {
    return this.manyShadows.stats.occupiedTiles;
  }

  update(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    service: RouteService,
    origin: Vec3d,
    playerS: number,
  ): void {
    let best: ExitSite | null = null;
    let bestD = 520;
    for (const site of this.sites) {
      const d = Math.abs(playerS - site.s);
      if (d < bestD) { bestD = d; best = site; }
    }
    if (!best) {
      this.group.visible = false;
      this.activeId = null;
      return;
    }

    const f = service.sample({ way: 'wb', s: best.s, offset: 0 });
    const wx = f.position[0] - origin[0];
    const wy = f.position[1] - origin[1];
    const wz = f.position[2] - origin[2];
    this.activeLightRoot.position.set(wx, wy, wz);
    const vFwd = new THREE.Vector3(f.forward[0], f.forward[1], f.forward[2]).normalize();
    const vRight = new THREE.Vector3(f.right[0], f.right[1], f.right[2]).normalize();
    const vUp = new THREE.Vector3().crossVectors(vRight, vFwd).normalize();
    const m = new THREE.Matrix4().makeBasis(vRight.clone().negate(), vUp, vFwd);
    this.activeLightRoot.quaternion.setFromRotationMatrix(m);
    this.shadowRoot.position.copy(this.activeLightRoot.position);
    this.shadowRoot.quaternion.copy(this.activeLightRoot.quaternion);
    this.shadowRoot.updateMatrixWorld(true);
    this.group.visible = true;

    const sMatA = this.signA.material as THREE.MeshBasicMaterial;
    const sMatB = this.signB.material as THREE.MeshBasicMaterial;
    sMatA.map = this.signTexs[best.id][0]; sMatA.needsUpdate = true;
    sMatB.map = this.signTexs[best.id][1]; sMatB.needsUpdate = true;

    // Transform emitters & shadowed lamps into current floating-origin world space
    this.activeLightRoot.updateMatrixWorld(true);
    const pA = new THREE.Vector3(-14.6, 5.2, 4.8).applyMatrix4(this.activeLightRoot.matrixWorld);
    const pB = new THREE.Vector3(-14.6, 3.2, 4.8).applyMatrix4(this.activeLightRoot.matrixWorld);
    const nIn = vFwd.clone().negate();
    const emitters: EmissiveSurface[] = [
      {
        id: `${best.id}-sign-a`,
        center: [pA.x, pA.y, pA.z],
        halfExtents: [3.6, 0.9, 0.3],
        normal: [nIn.x, nIn.y, nIn.z],
        radiance: [best.signColorA[0] * 18, best.signColorA[1] * 18, best.signColorA[2] * 18],
        power: 1.0,
      },
      {
        id: `${best.id}-sign-b`,
        center: [pB.x, pB.y, pB.z],
        halfExtents: [2.9, 0.65, 0.3],
        normal: [nIn.x, nIn.y, nIn.z],
        radiance: [best.signColorB[0] * 15, best.signColorB[1] * 15, best.signColorB[2] * 15],
        power: 1.0,
      },
    ];
    const occluders: OccluderBox[] = [];
    this.llPack.syncEmitters(emitters, occluders, {
      minX: wx - 28,
      maxX: wx + 28,
      minZ: wz - 32,
      maxZ: wz + 32,
      sliceHeights: [wy + 0.3, wy + 2.8],
    });
    if (this.activeId !== best.id || Math.abs(playerS - this.lastBakedS) > 25) {
      this.cascades.update(renderer);
      this.manyShadows.invalidateAll();
      this.lastBakedS = playerS;
    }

    const l1 = new THREE.Vector3(-13.8, 9.8, -8).applyMatrix4(this.activeLightRoot.matrixWorld);
    const l2 = new THREE.Vector3(-13.8, 9.8, 10).applyMatrix4(this.activeLightRoot.matrixWorld);
    const lights: ShadowedLightDesc[] = [
      {
        id: 1, kind: 'spot', position: [l1.x, l1.y, l1.z], direction: [0, -1, 0],
        color: best.lampColor, intensity: 4.8, range: 28, angleRad: 1.05, isMoving: false,
      },
      {
        id: 2, kind: 'spot', position: [l2.x, l2.y, l2.z], direction: [0, -1, 0],
        color: best.lampColor, intensity: 4.2, range: 28, angleRad: 1.05, isMoving: false,
      },
    ];
    // Dedicated tiny shadowScene (pylons + bollards only) avoids compiling 250k tris of night-drive shaders into depth pass!
    this.manyShadows.update(renderer, this.shadowScene, camera, lights, [], []);
    this.activeId = best.id;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
