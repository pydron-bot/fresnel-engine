/**
 * Procedural Time-of-Day Sky + Ground + City/Industrial Floodlight PMREM IBL Baker.
 * Replaces Three's white-box `RoomEnvironment` so metallic cars, glass, and armor reflect
 * authentic zenith/horizon/sunset/neon colors instead of generic white studio cards.
 */
import * as THREE from 'three';

export interface SkyIblPalette {
  zenith: THREE.ColorRepresentation;
  horizon: THREE.ColorRepresentation;
  ground: THREE.ColorRepresentation;
  /** Primary sun/moon/planet directional highlight color. */
  keyColor: THREE.ColorRepresentation;
  keyDir: [number, number, number];
  /** Optional accent strip lights (e.g. synthwave neon or industrial sodium floods). */
  accents?: { color: THREE.ColorRepresentation; dir: [number, number, number]; size?: number; intensity?: number }[];
}

export function bakeProceduralSkyIbl(
  renderer: THREE.WebGLRenderer,
  palette: SkyIblPalette,
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const iblScene = new THREE.Scene();
  const zenith = new THREE.Color(palette.zenith);
  const horizon = new THREE.Color(palette.horizon);
  const ground = new THREE.Color(palette.ground);
  const keyCol = new THREE.Color(palette.keyColor);
  const keyDir = new THREE.Vector3(...palette.keyDir).normalize();

  const domeGeo = new THREE.SphereGeometry(20, 32, 16);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uZenith: { value: zenith },
      uHorizon: { value: horizon },
      uGround: { value: ground },
      uKeyCol: { value: keyCol },
      uKeyDir: { value: keyDir },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith, uHorizon, uGround, uKeyCol, uKeyDir;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec3 col = d.y >= 0.0
          ? mix(uHorizon, uZenith, pow(clamp(d.y, 0.0, 1.0), 0.55))
          : mix(uHorizon * 0.55, uGround, clamp(-d.y * 2.2, 0.0, 1.0));
        float keyDot = max(dot(d, uKeyDir), 0.0);
        col += uKeyCol * (pow(keyDot, 64.0) * 5.0 + pow(keyDot, 8.0) * 0.45);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  iblScene.add(new THREE.Mesh(domeGeo, domeMat));

  const accentMeshes: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
  for (const a of palette.accents ?? []) {
    const sz = a.size ?? 3.6;
    const geo = new THREE.PlaneGeometry(sz * 2.2, sz * 0.65);
    const col = new THREE.Color(a.color).multiplyScalar(a.intensity ?? 2.8);
    const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    const dir = new THREE.Vector3(...a.dir).normalize();
    mesh.position.copy(dir).multiplyScalar(14);
    mesh.lookAt(0, 0, 0);
    iblScene.add(mesh);
    accentMeshes.push({ geo, mat });
  }

  const rt = pmrem.fromScene(iblScene, 0.035);
  const envTex = rt.texture;

  domeGeo.dispose();
  domeMat.dispose();
  for (const m of accentMeshes) {
    m.geo.dispose();
    m.mat.dispose();
  }
  pmrem.dispose();
  return envTex;
}
