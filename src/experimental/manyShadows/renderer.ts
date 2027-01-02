/**
 * WebGPU paged local-shadow atlas renderer (`src/experimental/manyShadows/renderer.ts`).
 *
 * Joins `VirtualLocalShadowAtlas` dirty-tile caching with RenderTarget-scoped hardware-scissor
 * sub-tile depth bakes (exact guardrail pattern from `src/webgpu/lighting/virtualShadowMaps.ts`:
 * ZERO full-atlas clears!) and PCSS contact-hardening soft shadows (sharp at the tire/pole foot,
 * soft farther off) evaluated across 50 lamps & oncoming headlights (top 4 on Phone).
 */
import * as THREE from 'three/webgpu';
import {
  cameraPosition, clamp, dot, float, floor, Fn, fract, If, max, min, mix, normalWorld,
  positionGeometry, positionWorld, pow, smoothstep, texture, uniform, uv, vec2, vec3, vec4,
  vertexColor,
} from 'three/tsl';
import { VirtualLocalShadowAtlas } from './atlas';
import type { ManyShadowsStats, ManyShadowsTier, MovingBounds, ShadowedLightDesc } from './types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Nearest/brightest shadowed lights evaluated per pixel with PCSS; all 50 live & cache in the 8×8 atlas. */
export const MANY_SHADOWS_SHADER_SLOTS = 8;

export interface ReceiverMatOptions {
  color: number;
  roughness?: number;
  metalness?: number;
  /** Multiply surface albedo by geometry vertex colors (for curved vehicles, trim, pedestrians). */
  useVertexColors?: boolean;
  /** Optional diffuse albedo map (e.g., procedural wet asphalt with lane stripes). */
  map?: THREE.Texture;
  /** Specular glint multiplier from shadowed lamps/headlights (wet asphalt, clearcoat paint). */
  specular?: number;
  shininess?: number;
  /** Soft unshadowed bounce tint so non-lit silhouettes remain readable at night. */
  ambient?: [number, number, number];
  /** Double-sided geometry flag. */
  side?: THREE.Side;
}

export interface ManyShadowsSystem {
  readonly atlas: VirtualLocalShadowAtlas;
  readonly renderTarget: THREE.RenderTarget;
  readonly texture: THREE.Texture;
  readonly uEnabled: N & { value: number };
  readonly uFlipY: N & { value: number };
  readonly stats: ManyShadowsStats;
  setTier(tier: ManyShadowsTier): void;
  setEnabled(on: boolean): void;
  /** Force every occupied tile to re-bake (e.g. after geometry swap or cold benchmark). */
  invalidateAll(): void;
  update(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    lights: readonly ShadowedLightDesc[],
    movedBounds: readonly MovingBounds[],
    hide?: readonly THREE.Object3D[],
    showAtlas?: boolean,
  ): void;
  makeReceiverMaterial(opts: ReceiverMatOptions): THREE.MeshStandardNodeMaterial;
  /** Diagnostic material visualizing the cached atlas tiles + per-tile freshness (green=baked, amber=cached). */
  makeAtlasDebugMaterial(): THREE.MeshBasicNodeMaterial;
  dispose(): void;
}

export function createManyShadowsSystem(initialTier: ManyShadowsTier = 'high'): ManyShadowsSystem {
  let atlas = new VirtualLocalShadowAtlas(initialTier);
  const makeRT = (px: number) => {
    const t = new THREE.RenderTarget(px, px, {
      type: THREE.HalfFloatType,
      depthBuffer: true,
      stencilBuffer: false,
    });
    t.texture.minFilter = THREE.NearestFilter;
    t.texture.magFilter = THREE.NearestFilter;
    t.texture.generateMipmaps = false;
    t.texture.name = 'ManyShadows paged atlas';
    return t;
  };
  let rt = makeRT(atlas.config.atlasPx);
  const atlasTexNode = texture(rt.texture);

  const uEnabled = uniform(1);
  const uFlipY = uniform(1);
  const uActiveCount = uniform(0);
  const uLightView = uniform(new THREE.Matrix4());
  const uLightRange = uniform(25.0);
  const uAtlasCols = uniform(atlas.config.gridCols);
  const uAtlasPx = uniform(atlas.config.atlasPx);
  const uTilePx = uniform(atlas.config.tilePx);

  const uSlotMats = Array.from({ length: MANY_SHADOWS_SHADER_SLOTS }, () => uniform(new THREE.Matrix4()));
  const uSlotPos = Array.from({ length: MANY_SHADOWS_SHADER_SLOTS }, () => uniform(new THREE.Vector4(0, -100, 0, 1)));
  const uSlotDir = Array.from({ length: MANY_SHADOWS_SHADER_SLOTS }, () => uniform(new THREE.Vector4(0, -1, 0, 0.5)));
  const uSlotCol = Array.from({ length: MANY_SHADOWS_SHADER_SLOTS }, () => uniform(new THREE.Vector3(0, 0, 0)));
  const uSlotRect = Array.from({ length: MANY_SHADOWS_SHADER_SLOTS }, () => uniform(new THREE.Vector4(0, 0, 0.125, 0.125)));

  // Per-tile state DataTexture (8×8 RGBA = occupied, bakedThisFrame, moving, unused) for live debug quad!
  const tileStateData = new Uint8Array(8 * 8 * 4);
  const tileStateTex = new THREE.DataTexture(tileStateData, 8, 8, THREE.RGBAFormat);
  tileStateTex.minFilter = THREE.NearestFilter;
  tileStateTex.magFilter = THREE.NearestFilter;
  tileStateTex.needsUpdate = true;

  // Scissor-respecting sub-tile clear quad (`autoClear = false` never wipes cached neighbor tiles!)
  // NOTE: z = 0.999 (strictly < 1.0) so WebGPU's depth clip never drops the clear quad!
  const clearMat = new THREE.MeshBasicNodeMaterial();
  clearMat.lights = false;
  clearMat.toneMapped = false;
  clearMat.depthTest = true;
  clearMat.depthFunc = THREE.AlwaysDepth;
  clearMat.depthWrite = true;
  clearMat.side = THREE.DoubleSide;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (clearMat as any).vertexNode = vec4(positionGeometry.xy, float(0.999), float(1.0));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (clearMat as any).colorNode = vec4(1.0, 1.0, 1.0, 1.0);
  const clearQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), clearMat);
  clearQuad.frustumCulled = false;
  const clearScene = new THREE.Scene();
  clearScene.add(clearQuad);
  const clearCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);

  // Unlit linear view-depth override shader (`lights = false` prevents recursive shadows!)
  const depthMat = new THREE.MeshBasicNodeMaterial();
  depthMat.lights = false;
  depthMat.side = THREE.DoubleSide;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (depthMat as any).colorNode = Fn(() => {
    const lv = uLightView.mul(vec4(positionWorld, 1.0));
    const zNorm = clamp(lv.z.negate().div(uLightRange), 0.0, 1.0);
    return vec4(zNorm, zNorm, zNorm, 1.0);
  })();

  const spotCam = new THREE.PerspectiveCamera(75, 1, 0.4, 30);
  const tmpTarget = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();
  const tmpCamPos = new THREE.Vector3();
  const biasMat = new THREE.Matrix4().set(
    0.5, 0, 0, 0.5,
    0, 0.5, 0, 0.5,
    0, 0, 0.5, 0.5,
    0, 0, 0, 1,
  );
  const tmpVP = new THREE.Matrix4();
  const stats: ManyShadowsStats = {
    activeLights: 0,
    shadowedLights: 0,
    maxSlots: atlas.config.maxSlots,
    tilesBakedThisFrame: 0,
    tilesCached: 0,
    atlasPx: atlas.config.atlasPx,
    tilePx: atlas.config.tilePx,
    cpuMs: 0,
  };

  function setupLightCam(l: ShadowedLightDesc): void {
    spotCam.fov = Math.min(136, (l.angleRad * 2 * 180) / Math.PI);
    spotCam.aspect = 1;
    spotCam.near = 0.45;
    spotCam.far = Math.max(2, l.range);
    spotCam.updateProjectionMatrix();
    spotCam.position.set(l.position[0], l.position[1], l.position[2]);
    tmpTarget.set(l.position[0] + l.direction[0], l.position[1] + l.direction[1], l.position[2] + l.direction[2]);
    if (Math.abs(l.direction[1]) > 0.92) {
      tmpUp.set(0, 0, 1);
    } else {
      tmpUp.set(0, 1, 0);
    }
    spotCam.up.copy(tmpUp);
    spotCam.lookAt(tmpTarget);
    spotCam.updateMatrixWorld(true);
  }

  const slotMatCache = Array.from({ length: 64 }, () => new THREE.Matrix4());
  const debugMaterials: THREE.MeshBasicNodeMaterial[] = [];

  const sys: ManyShadowsSystem = {
    get atlas() { return atlas; },
    get renderTarget() { return rt; },
    get texture() { return rt.texture; },
    uEnabled,
    uFlipY,
    stats,
    setTier(tier) {
      if (tier === atlas.config.tier) return;
      rt.dispose();
      atlas = new VirtualLocalShadowAtlas(tier);
      rt = makeRT(atlas.config.atlasPx);
      atlasTexNode.value = rt.texture;
      uAtlasCols.value = atlas.config.gridCols;
      uAtlasPx.value = atlas.config.atlasPx;
      uTilePx.value = atlas.config.tilePx;
      stats.maxSlots = atlas.config.maxSlots;
      stats.atlasPx = atlas.config.atlasPx;
      stats.tilePx = atlas.config.tilePx;
      for (const m of debugMaterials) {
        // Rebind debug texture node reference if tier changed
        m.needsUpdate = true;
      }
    },
    setEnabled(on) {
      uEnabled.value = on ? 1 : 0;
    },
    invalidateAll() {
      atlas.invalidateAll();
    },
    update(renderer, scene, camera, lights, movedBounds, hide = [], showAtlas = true) {
      const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
      camera.getWorldPosition(tmpCamPos);
      const { selected, toBake, tilesCached } = atlas.planFrame(lights, [tmpCamPos.x, tmpCamPos.y, tmpCamPos.z], movedBounds);
      const bakedSet = new Set(toBake.map((b) => b.slot.tileIdx));

      if (toBake.length > 0 && uEnabled.value > 0.5) {
        const prevRT = renderer.getRenderTarget();
        const prevAutoClear = renderer.autoClear;
        const prevScissor = renderer.getScissorTest();
        const prevOverride = scene.overrideMaterial;
        const prevBg = scene.background;
        const prevFog = scene.fog;
        const prevTM = renderer.toneMapping;
        const prevVis = hide.map((o) => o.visible);
        for (const o of hide) o.visible = false;

        // CRITICAL (Three.js r0.186 WebGPU): `scene.background` triggers a full-RT `loadOp: 'clear'`
        // ignoring `autoClear = false` & `scissorTest = true`! Must null it out during tile bakes!
        scene.background = null;
        scene.fog = null;
        renderer.toneMapping = THREE.NoToneMapping;
        renderer.autoClear = false;
        renderer.setRenderTarget(rt);

        const tp = atlas.config.tilePx;
        const ap = atlas.config.atlasPx;
        try {
          for (const { light, slot } of toBake) {
            setupLightCam(light);
            uLightView.value.copy(spotCam.matrixWorldInverse);
            uLightRange.value = Math.max(2, light.range);
            tmpVP.multiplyMatrices(spotCam.projectionMatrix, spotCam.matrixWorldInverse);
            slotMatCache[slot.tileIdx].multiplyMatrices(biasMat, tmpVP);

            const px = slot.tileX * tp;
            const py = slot.tileY * tp;
            // Scope BOTH viewport AND scissor on the RenderTarget itself (WebGPU guardrail!)
            rt.viewport.set(px, py, tp, tp);
            rt.scissor.set(px, py, tp, tp);
            rt.scissorTest = true;
            renderer.setScissorTest(true);
            // Clear ONLY this tile's depth + color to 1.0!
            renderer.render(clearScene, clearCam);
            // Bake scene linear depth into this tile!
            scene.overrideMaterial = depthMat;
            renderer.render(scene, spotCam);
          }
        } finally {
          rt.scissorTest = false;
          rt.viewport.set(0, 0, ap, ap);
          rt.scissor.set(0, 0, ap, ap);
          scene.overrideMaterial = prevOverride;
          scene.background = prevBg;
          scene.fog = prevFog;
          renderer.setScissorTest(prevScissor);
          renderer.setRenderTarget(prevRT);
          renderer.autoClear = prevAutoClear;
          renderer.toneMapping = prevTM;
          hide.forEach((o, i) => { o.visible = prevVis[i]; });
        }
      }

      // Update diagnostic tile freshness DataTexture only when the atlas overlay is visible!
      if (showAtlas) {
        tileStateData.fill(0);
        const movingIds = new Set(lights.filter((l) => l.isMoving).map((l) => l.id));
        for (const sl of atlas.slots) {
          if (sl.lightId === null) continue;
          const idx = (sl.tileY * 8 + sl.tileX) * 4;
          tileStateData[idx + 0] = 255; // occupied
          tileStateData[idx + 1] = bakedSet.has(sl.tileIdx) ? 255 : 0; // baked this frame
          tileStateData[idx + 2] = movingIds.has(sl.lightId) ? 255 : 0; // dynamic moving light
          tileStateData[idx + 3] = 255;
        }
        tileStateTex.needsUpdate = true;
      }
      const cols = atlas.config.gridCols;

      // Bind nearest/brightest slots (`MANY_SHADOWS_SHADER_SLOTS` on High, `4` on Phone) to shader uniforms
      const shaderCap = atlas.config.tier === 'phone' ? 4 : MANY_SHADOWS_SHADER_SLOTS;
      const sc = Math.min(shaderCap, selected.length);
      uActiveCount.value = sc;
      const invCols = 1 / cols;
      for (let i = 0; i < MANY_SHADOWS_SHADER_SLOTS; i++) {
        if (i < sc) {
          const { light, slot } = selected[i];
          uSlotMats[i].value.copy(slotMatCache[slot.tileIdx]);
          uSlotPos[i].value.set(light.position[0], light.position[1], light.position[2], light.range);
          uSlotDir[i].value.set(light.direction[0], light.direction[1], light.direction[2], Math.cos(light.angleRad));
          uSlotCol[i].value.set(light.color[0] * light.intensity, light.color[1] * light.intensity, light.color[2] * light.intensity);
          uSlotRect[i].value.set(slot.tileX * invCols, slot.tileY * invCols, invCols, invCols);
        } else {
          uSlotPos[i].value.set(0, -100, 0, 1);
          uSlotCol[i].value.set(0, 0, 0);
        }
      }

      stats.activeLights = lights.length;
      stats.shadowedLights = selected.length;
      stats.tilesBakedThisFrame = toBake.length;
      stats.tilesCached = tilesCached;
      stats.cpuMs = Number(((typeof performance !== 'undefined' ? performance.now() : 0) - t0).toFixed(3));
    },
    makeReceiverMaterial(opts) {
      const mat = new THREE.MeshStandardNodeMaterial();
      mat.color = new THREE.Color(opts.color);
      mat.roughness = opts.roughness ?? 0.78;
      mat.metalness = opts.metalness ?? 0.08;
      if (opts.side !== undefined) mat.side = opts.side;
      if (opts.map) mat.map = opts.map;
      if (opts.useVertexColors) mat.vertexColors = true;

      const alb = uniform(new THREE.Color(opts.color));
      const specK = float(opts.specular ?? 0.25);
      const specPow = float(opts.shininess ?? 36.0);
      const ambCol = vec3(...(opts.ambient ?? [0.015, 0.022, 0.038]));

      // Evaluate local lights with PCSS contact-hardening soft shadows directly from the cached atlas!
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (mat as any).emissiveNode = Fn(() => {
        const wp = positionWorld.toVar();
        const wn = normalWorld.normalize().toVar();
        const vDir = cameraPosition.sub(wp).normalize().toVar();
        // Normal-offset bias kills acne on poles, barriers & curved car flanks!
        const biasWp = wp.add(wn.mul(0.055)).toVar();

        let surfRgb: N = vec3(alb.r, alb.g, alb.b);
        if (opts.useVertexColors) surfRgb = surfRgb.mul(vertexColor().rgb);
        if (opts.map) surfRgb = surfRgb.mul(texture(opts.map, uv()).rgb);
        const baseAlb = surfRgb.toVar();

        const accDiff = vec3(0.0, 0.0, 0.0).toVar();
        const accSpec = vec3(0.0, 0.0, 0.0).toVar();
        const offsets: [number, number][] = [
          [0.0, 0.0],
          [0.85, 0.25],
          [-0.72, 0.52],
          [-0.14, -0.82],
        ];
        const insetFrac = float(1.5).div(uAtlasPx);
        const usableFrac = uTilePx.sub(3.0).div(uAtlasPx);

        for (let i = 0; i < MANY_SHADOWS_SHADER_SLOTS; i++) {
          const sp = uSlotPos[i];
          const sd = uSlotDir[i];
          const sc = uSlotCol[i];
          const sr = uSlotRect[i];
          const dVec = sp.xyz.sub(wp);
          const dist2 = dot(dVec, dVec);
          const range = sp.w;

          // Early-out skip for inactive slots or pixels strictly outside the light's radius!
          If(dist2.lessThan(range.mul(range)).and(uActiveCount.greaterThan(i)), () => {
            const dist = max(float(0.35), dist2.sqrt());
            const lDir = dVec.div(dist);
            const atten = clamp(float(1.0).sub(dist.div(range)), 0.0, 1.0);
            const atten2 = atten.mul(atten);
            const spotCos = dot(lDir.negate(), sd.xyz);
            const cone = smoothstep(sd.w, sd.w.add(0.16), spotCos);
            const nDotL = max(float(0.0), dot(wn, lDir));

            If(cone.greaterThan(0.004).and(nDotL.greaterThan(0.004)), () => {
              const sh = float(1.0).toVar();
              If(uEnabled.greaterThan(0.5), () => {
                // Project biased world pos into light clip UV & EXACT linear view-Z matching `depthMat`!
                const clip = uSlotMats[i].mul(vec4(biasWp, 1.0));
                const lUv = clip.xy.div(max(float(0.01), clip.w)).toVar();
                const inBounds = lUv.x.greaterThan(0.015).and(lUv.x.lessThan(0.985))
                  .and(lUv.y.greaterThan(0.015)).and(lUv.y.lessThan(0.985));
                If(inBounds, () => {
                  const recvZ = clamp(dot(biasWp.sub(sp.xyz), sd.xyz).div(range), 0.0, 1.0);
                  // WebGPU RT orientation controlled by uFlipY (1 = flip local Y inside tile)
                  const ly = mix(lUv.y, float(1.0).sub(lUv.y), uFlipY);
                  const tileLoc = vec2(lUv.x, ly);
                  const minUv = sr.xy.add(insetFrac);
                  const maxUv = sr.xy.add(sr.zw).sub(insetFrac);

                  // Step 1: single blocker tap estimates receiver-to-blocker distance for PCSS penumbra scaling!
                  const aCenterUv = clamp(sr.xy.add(insetFrac).add(tileLoc.mul(usableFrac)), minUv, maxUv);
                  const zBlock = atlasTexNode.sample(aCenterUv).level(float(0)).r;
                  const gap = max(float(0.0), recvZ.sub(zBlock));
                  // Contact-hardening: razor-tight at tire/pole foot (0.002), wide soft penumbra farther out (0.032)!
                  const penumbra = clamp(gap.mul(0.16).add(0.002), 0.002, 0.032);

                  // Step 2: 4-tap contact-hardening PCF strictly clamped inside tile gutters!
                  const visSum = float(0.0).toVar();
                  for (const [ox, oy] of offsets) {
                    const tapLoc = clamp(tileLoc.add(vec2(ox, oy).mul(penumbra)), vec2(0.0), vec2(1.0));
                    const tapUv = clamp(sr.xy.add(insetFrac).add(tapLoc.mul(usableFrac)), minUv, maxUv);
                    const sZ = atlasTexNode.sample(tapUv).level(float(0)).r;
                    visSum.addAssign(smoothstep(recvZ.sub(0.022), recvZ.sub(0.004), sZ));
                  }
                  sh.assign(visSum.mul(0.25));
                });
              });

              const rad = sc.mul(atten2).mul(cone).mul(sh);
              accDiff.addAssign(rad.mul(nDotL));
              // Wet road / clearcoat specular glint inside shadowed light pools!
              const hVec = lDir.add(vDir).normalize();
              const spec = pow(max(float(0.0), dot(wn, hVec)), specPow).mul(specK);
              accSpec.addAssign(rad.mul(spec).mul(nDotL.add(0.15)));
            });
          });
        }
        return baseAlb.mul(accDiff.add(ambCol)).add(accSpec);
      })();
      return mat;
    },
    makeAtlasDebugMaterial() {
      const m = new THREE.MeshBasicNodeMaterial();
      m.lights = false;
      m.depthTest = false;
      m.depthWrite = false;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (m as any).colorNode = Fn(() => {
        const guv = uv().toVar();
        const cols = uAtlasCols;
        const cell = guv.mul(cols);
        const fuv = fract(cell);
        const tileXY = floor(cell);
        const edge = min(min(fuv.x, float(1.0).sub(fuv.x)), min(fuv.y, float(1.0).sub(fuv.y)));
        const isBorder = float(1.0).sub(smoothstep(0.0, 0.08, edge));

        // Sample depth: 1.0 = clear sky (dark), closer casters glow crisp cyan-white!
        const d = atlasTexNode.sample(guv).level(float(0)).r;
        const visDepth = clamp(float(1.0).sub(d).mul(1.85), 0.0, 1.0);
        // Sample state texture (`tileStateTex` is 8×8)
        const sUv = tileXY.add(0.5).div(8.0);
        const st = texture(tileStateTex, sUv).level(float(0));
        const occupied = st.r;
        const bakedNow = st.g;
        const isMoving = st.b;

        const baseCol = mix(vec3(0.05, 0.07, 0.11), vec3(visDepth.mul(0.85), visDepth.mul(0.92), visDepth), occupied);
        // Green border = baked this frame, Cyan = moving headlight, Amber = cached hit (0 redraw!)
        const borderCol = mix(
          mix(vec3(0.95, 0.65, 0.15), vec3(0.18, 0.95, 0.42), bakedNow),
          vec3(0.22, 0.82, 1.0),
          isMoving.mul(bakedNow),
        );
        return vec4(mix(baseCol, borderCol, isBorder.mul(occupied).mul(0.92)), 1.0);
      })();
      debugMaterials.push(m);
      return m;
    },
    dispose() {
      rt.dispose();
      tileStateTex.dispose();
      clearQuad.geometry.dispose();
      clearMat.dispose();
      depthMat.dispose();
      for (const m of debugMaterials) m.dispose();
    },
  };
  return sys;
}
