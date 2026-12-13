/**
 * Reusable First-Person ViewModel Rig (`FirstPersonViewModelRig`) for Fresnel Engine:
 *  - Attaches directly to the active PerspectiveCamera so weapon models inherit live scene lighting & IBL
 *  - Uses scale-preserving anti-wall-clipping projection (0.38× distance & scale) so barrels stay inside
 *    the player's collision capsule while looking identical on screen
 *  - Smooth hip-fire ↔ ADS interpolation, walk bobbing, turn sway, weapon swap draw-up, recoil kick & melee slash
 *
 * WebGPU: the rig needs no separate viewmodel pass or depth hack. It is ordinary scene geometry parented to the camera,
 * so it renders in the main `WebGPURenderer` pass (and the post chain's depth/normal pre-pass) with the scene's sun
 * shadows, IBL and lights, and post effects see consistent depth/motion. Wall clipping is prevented geometrically:
 * the whole weapon sits within ~0.4 m of the eye (inside the player's 0.62 m collision radius) and the camera's near
 * plane must be ≤ ~0.05 m. The muzzle flash is a `MeshBasicNodeMaterial`.
 */
import * as THREE from 'three/webgpu';

export interface ViewModelSlot {
  group: THREE.Object3D;
  muzzle?: THREE.Object3D;
  isMelee?: boolean;
  hipOffset?: [number, number, number];
  adsOffset?: [number, number, number];
}

export interface ViewModelUpdateInput {
  dt: number;
  moveSpeed: number;
  onGround: boolean;
  ads: boolean;
  lookDeltaX: number;
  lookDeltaY: number;
  visible: boolean;
}

export class FirstPersonViewModelRig {
  /** Anchor attached to the camera. */
  readonly anchor = new THREE.Group();
  /** Animated weapon container inside `anchor`. */
  readonly vmRoot = new THREE.Group();
  readonly slots: ViewModelSlot[] = [];

  private activeIndex = 0;
  private adsBlend = 0;
  private switchT = 0;
  private bobPhase = 0;
  private recoil = 0;
  private slashT = 1;
  private slashDir = 1;
  private swayX = 0;
  private swayY = 0;
  private flashT = 0;
  private readonly muzzleFlash: THREE.Mesh;
  private readonly fillLight: THREE.PointLight;
  private readonly worldScale: number;

  constructor(camera: THREE.Camera, worldScale = 0.38) {
    this.worldScale = worldScale;
    this.anchor.name = 'fe-fp-viewmodel-anchor';
    this.anchor.scale.setScalar(worldScale);
    this.anchor.add(this.vmRoot);

    // Subtle close-range fill light so metallic weapon chassis stay crisp even in shadowed bays
    this.fillLight = new THREE.PointLight(0xdbeafe, 0.75, 2.2);
    this.fillLight.position.set(-0.22, 0.25, 0.12);
    this.anchor.add(this.fillLight);

    // Compact muzzle flash star attached dynamically to active slot muzzle
    const flashGeo = new THREE.OctahedronGeometry(0.06, 0);
    const flashMat = new THREE.MeshBasicNodeMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    flashMat.name = 'fe-vm-muzzle-flash';
    this.muzzleFlash = new THREE.Mesh(flashGeo, flashMat);
    this.muzzleFlash.name = 'fe-vm-muzzle-flash';
    this.muzzleFlash.visible = false;
    this.vmRoot.add(this.muzzleFlash);

    camera.add(this.anchor);
  }

  /** Replace or set all viewmodel weapon slots. */
  setSlots(slots: ViewModelSlot[]): void {
    for (const s of this.slots) {
      s.group.removeFromParent();
    }
    this.slots.length = 0;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      slot.group.visible = i === this.activeIndex;
      this.vmRoot.add(slot.group);
      this.slots.push(slot);
    }
    this.setActiveSlot(Math.min(this.activeIndex, Math.max(0, this.slots.length - 1)), false);
  }

  get activeSlotIndex(): number {
    return this.activeIndex;
  }

  setActiveSlot(index: number, animate = true): void {
    if (this.slots.length === 0) return;
    const clamped = Math.max(0, Math.min(this.slots.length - 1, index));
    if (clamped !== this.activeIndex && animate) {
      this.switchT = 1.0;
    }
    this.activeIndex = clamped;
    for (let i = 0; i < this.slots.length; i++) {
      this.slots[i].group.visible = i === clamped;
    }
  }

  triggerRecoil(strength = 1.0, flashColorHex = 0xffd166): void {
    this.recoil = Math.min(1.6, this.recoil + strength);
    const slot = this.slots[this.activeIndex];
    if (slot && !slot.isMelee) {
      (this.muzzleFlash.material as THREE.MeshBasicNodeMaterial).color.setHex(flashColorHex);
      this.flashT = 0.055;
      this.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
      if (slot.muzzle) {
        slot.group.updateMatrixWorld(true);
        const mPos = new THREE.Vector3();
        slot.muzzle.getWorldPosition(mPos);
        this.vmRoot.worldToLocal(mPos);
        this.muzzleFlash.position.copy(mPos);
      } else {
        this.muzzleFlash.position.set(0, 0.02, -0.58);
      }
    }
  }

  triggerSlash(): void {
    this.slashT = 0;
    this.slashDir = -this.slashDir;
  }

  /** World-space barrel muzzle origin for spawning tracers/projectiles cleanly from the gun barrel. */
  getMuzzleWorldPos(out: THREE.Vector3): boolean {
    const slot = this.slots[this.activeIndex];
    if (!slot || !this.anchor.visible) return false;
    this.anchor.updateMatrixWorld(true);
    if (slot.muzzle) {
      slot.muzzle.getWorldPosition(out);
      return true;
    }
    out.set(0, 0.02, -0.6).applyMatrix4(this.vmRoot.matrixWorld);
    return true;
  }

  update(inp: ViewModelUpdateInput): void {
    const dt = Math.min(Math.max(inp.dt, 0.001), 0.05);
    this.anchor.visible = inp.visible && this.slots.length > 0;
    if (!this.anchor.visible) return;

    const slot = this.slots[this.activeIndex];
    const hip = slot?.hipOffset ?? [0.17, -0.17, -0.36];
    const adsPos = slot?.adsOffset ?? [0.0, -0.115, -0.30];

    const adsTarget = inp.ads && !slot?.isMelee ? 1 : 0;
    this.adsBlend += (adsTarget - this.adsBlend) * Math.min(1, dt * 14);
    this.switchT = Math.max(0, this.switchT - dt * 4.5);
    this.recoil = Math.max(0, this.recoil - dt * 9.5);
    this.flashT = Math.max(0, this.flashT - dt);
    this.muzzleFlash.visible = this.flashT > 0;

    // Walk bobbing & weapon turn sway
    const bobScale = inp.onGround ? Math.min(1, inp.moveSpeed / 8.5) : 0.08;
    this.bobPhase += dt * (2.4 + inp.moveSpeed * 1.15);
    const bobAmp = (1 - this.adsBlend * 0.72) * bobScale;
    const bobX = Math.sin(this.bobPhase) * 0.011 * bobAmp;
    const bobY = Math.abs(Math.cos(this.bobPhase)) * 0.011 * bobAmp;

    const targetSwayX = THREE.MathUtils.clamp(-inp.lookDeltaX * 0.35, -0.04, 0.04) * (1 - this.adsBlend * 0.65);
    const targetSwayY = THREE.MathUtils.clamp(-inp.lookDeltaY * 0.35, -0.03, 0.03) * (1 - this.adsBlend * 0.65);
    this.swayX += (targetSwayX - this.swayX) * Math.min(1, dt * 12);
    this.swayY += (targetSwayY - this.swayY) * Math.min(1, dt * 12);

    // Melee slash arc
    let sx = 0, sy = 0, sz = 0, rx = 0, rz = 0;
    if (this.slashT < 1) {
      this.slashT = Math.min(1, this.slashT + dt * 4.4);
      const u = this.slashT;
      const arc = Math.sin(u * Math.PI);
      sx = -0.22 * this.slashDir * (u - 0.5) * 2;
      sy = 0.05 * arc;
      sz = -0.16 * arc;
      rx = -0.32 * arc;
      rz = 0.85 * this.slashDir * (u - 0.5);
    }

    const bx = THREE.MathUtils.lerp(hip[0], adsPos[0], this.adsBlend);
    const by = THREE.MathUtils.lerp(hip[1], adsPos[1], this.adsBlend);
    const bz = THREE.MathUtils.lerp(hip[2], adsPos[2], this.adsBlend);

    this.vmRoot.position.set(
      bx + bobX + this.swayX + sx,
      by + bobY + this.swayY - this.switchT * 0.28 - (inp.onGround ? 0 : 0.018) + sy,
      bz + this.recoil * 0.065 * (1 - 0.45 * this.adsBlend) + sz,
    );
    this.vmRoot.rotation.set(
      this.recoil * 0.13 + rx - this.switchT * 0.35,
      this.swayX * 0.65,
      rz - this.swayX * 0.5,
    );
  }

  get scaleFactor(): number {
    return this.worldScale;
  }

  dispose(): void {
    this.anchor.removeFromParent();
  }
}
