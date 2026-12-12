/**
 * Octahedral Impostor Atlas Baker & 1-Draw Instanced Renderer (`src/world/impostor.ts`) for Fresnel Engine (`v3.4.0`):
 *  - Encodes/decodes upper-hemisphere view directions to a uniform N×N octahedral grid (`octahedralEncode` / `octahedralDecode`)
 *  - Bakes any 3D mesh/tree into an N×N octahedral sprite atlas `WebGLRenderTarget` at load time
 *  - Renders thousands of distant trees/props in **1 single instanced draw call** with view-angle-reactive frame lookup!
 */
import * as THREE from 'three';

/** Encode a unit direction `(x, y >= 0, z)` on the upper hemisphere to `[0, 1] × [0, 1]` octahedral UV. */
export function octahedralHemiEncode(x: number, y: number, z: number): [number, number] {
  const cy = Math.max(0, y);
  const l1 = Math.abs(x) + cy + Math.abs(z) || 1;
  const px = x / l1;
  const pz = z / l1;
  // Rotate diamond by 45° so upper hemisphere fills full [0, 1]² square cleanly
  const u = (px + pz) * 0.5 + 0.5;
  const v = (px - pz) * 0.5 + 0.5;
  return [THREE.MathUtils.clamp(u, 0, 1), THREE.MathUtils.clamp(v, 0, 1)];
}

/** Decode an `[0, 1] × [0, 1]` octahedral UV back to a unit upper-hemisphere direction `(x, y >= 0, z)`. */
export function octahedralHemiDecode(u: number, v: number): THREE.Vector3 {
  const tu = u * 2 - 1;
  const tv = v * 2 - 1;
  const x = (tu + tv) * 0.5;
  const z = (tu - tv) * 0.5;
  const y = Math.max(0, 1 - Math.abs(x) - Math.abs(z));
  return new THREE.Vector3(x, y, z).normalize();
}

export interface ImpostorBakeOptions {
  /** Number of octahedral cells per axis (e.g. 6 = 36 views, 8 = 64 views). Default 6. */
  grid?: number;
  /** Resolution of each baked cell in pixels (default 128 -> 768×768 atlas for grid=6). */
  cellSize?: number;
}

export class OctahedralImpostorAtlas {
  readonly target: THREE.WebGLRenderTarget;
  readonly grid: number;
  readonly radius: number;
  readonly centerY: number;

  constructor(
    renderer: THREE.WebGLRenderer,
    sourceModel: THREE.Object3D,
    opts: ImpostorBakeOptions = {},
  ) {
    this.grid = Math.max(2, Math.min(12, Math.round(opts.grid ?? 6)));
    const cellSize = Math.max(32, Math.min(256, Math.round(opts.cellSize ?? 128)));
    const atlasSize = this.grid * cellSize;

    this.target = new THREE.WebGLRenderTarget(atlasSize, atlasSize, {
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: true,
      type: THREE.UnsignedByteType,
    });
    this.target.texture.colorSpace = THREE.SRGBColorSpace;

    // Measure bounding sphere of source model in isolated bake scene
    const clone = sourceModel.clone(true);
    clone.position.set(0, 0, 0);
    clone.rotation.set(0, 0, 0);
    clone.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(clone);
    const sphere = new THREE.Sphere();
    box.getBoundingSphere(sphere);
    this.radius = Math.max(0.5, sphere.radius);
    this.centerY = sphere.center.y;
    clone.position.set(-sphere.center.x, -sphere.center.y, -sphere.center.z);

    const bakeScene = new THREE.Scene();
    bakeScene.add(clone);
    const hemi = new THREE.HemisphereLight(0xdceaff, 0x3b4836, 1.35);
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
    sun.position.set(5, 8, 4);
    bakeScene.add(hemi, sun);

    const r = this.radius * 1.06;
    const cam = new THREE.OrthographicCamera(-r, r, r, -r, 0.1, r * 6);

    const prevTarget = renderer.getRenderTarget();
    const prevScissor = renderer.getScissorTest();
    const prevAutoClear = renderer.autoClear;
    const prevClearAlpha = renderer.getClearAlpha();
    const prevClearColor = new THREE.Color();
    renderer.getClearColor(prevClearColor);

    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = false;
    renderer.clear(true, true, true);
    renderer.setScissorTest(true);

    for (let gy = 0; gy < this.grid; gy++) {
      for (let gx = 0; gx < this.grid; gx++) {
        const u = (gx + 0.5) / this.grid;
        const v = (gy + 0.5) / this.grid;
        const dir = octahedralHemiDecode(u, v);
        cam.position.copy(dir).multiplyScalar(r * 3);
        cam.up.set(0, 1, 0);
        if (Math.abs(dir.y) > 0.995) cam.up.set(0, 0, -1);
        cam.lookAt(0, 0, 0);

        const vx = gx * cellSize;
        const vy = gy * cellSize;
        renderer.setViewport(vx, vy, cellSize, cellSize);
        renderer.setScissor(vx, vy, cellSize, cellSize);
        renderer.render(bakeScene, cam);
      }
    }

    renderer.setScissorTest(prevScissor);
    renderer.autoClear = prevAutoClear;
    renderer.setClearColor(prevClearColor, prevClearAlpha);
    renderer.setRenderTarget(prevTarget);
  }

  /** Build a 1-draw camera-facing instanced octahedral impostor forest/prop field! */
  createInstancedField(
    positions: readonly { x: number; y: number; z: number; scale?: number }[],
  ): THREE.InstancedMesh {
    const geo = new THREE.PlaneGeometry(this.radius * 2.12, this.radius * 2.12);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uAtlas: { value: this.target.texture },
        uGrid: { value: this.grid },
      },
      transparent: false,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uGrid;
        varying vec2 vUv;
        void main() {
          vec3 instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          float sx = length(vec3(instanceMatrix[0][0], instanceMatrix[0][1], instanceMatrix[0][2]));
          float sy = length(vec3(instanceMatrix[1][0], instanceMatrix[1][1], instanceMatrix[1][2]));
          vec3 toCam = normalize(cameraPosition - instPos);

          // Select nearest octahedral cell from camera-to-instance direction
          float cy = max(0.0, toCam.y);
          float l1 = max(1e-4, abs(toCam.x) + cy + abs(toCam.z));
          float px = toCam.x / l1;
          float pz = toCam.z / l1;
          vec2 octUv = clamp(vec2((px + pz) * 0.5 + 0.5, (px - pz) * 0.5 + 0.5), 0.0, 0.999);
          vec2 cell = floor(octUv * uGrid);
          vUv = (cell + uv) / uGrid;

          // Cylindrical/spherical billboard facing camera
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 worldPos = instPos + right * (position.x * sx) + up * (position.y * sy);
          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uAtlas;
        varying vec2 vUv;
        void main() {
          vec4 c = texture2D(uAtlas, vUv);
          if (c.a < 0.45) discard;
          gl_FragColor = vec4(c.rgb, 1.0);
        }
      `,
    });

    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, positions.length));
    mesh.frustumCulled = false;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < positions.length; i++) {
      const p = positions[i];
      const sc = p.scale ?? 1;
      dummy.position.set(p.x, p.y + this.centerY * sc, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    return mesh;
  }

  dispose(): void {
    this.target.dispose();
  }
}
