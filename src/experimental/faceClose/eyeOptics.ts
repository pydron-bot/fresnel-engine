/**
 * Optical eyeball + cornea refraction + wet tear-film meniscus + upper-lid cast shadow.
 *
 * Adapted from EddizEge/nobody (`src/goz/goz.wgsl`).
 * Copyright (c) 2026 Ediz Ege Mercan (MIT License; see LICENSE-nobody.txt).
 *
 * Geometry fits directly into `LivelyFace`'s `own`-deformed eye sockets (`extractEyeSockets`).
 * Works identically in WebGPU and WebGL 2 via pure TSL nodes with zero texture downloads.
 */
import * as THREE from 'three/webgpu';
import {
  abs, atan, attribute, cameraPosition, clamp, cos, cross, dot, exp, float, length, max, mix,
  mx_noise_float, normalWorld, normalize, positionWorld, pow, reflect, refract,
  sin, smoothstep, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import type { EyeSocketInfo } from './headMesh';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface EyeOpticsHandle {
  readonly group: THREE.Group;
  readonly material: THREE.MeshPhysicalNodeMaterial;
  setIrisColor(hex: THREE.ColorRepresentation): void;
  setGaze(yawRad: number, pitchRad: number): void;
  setLight(dir: THREE.Vector3, color: THREE.ColorRepresentation): void;
  dispose(): void;
}

/**
 * Create paired optical eyeballs + wet lower-lid meniscus strips aligned to `leftEye` and `rightEye`.
 */
export function createOpticalEyes(leftEye: EyeSocketInfo, rightEye: EyeSocketInfo, irisHex: THREE.ColorRepresentation = 0x4e321d): EyeOpticsHandle {
  const group = new THREE.Group();
  group.name = 'face-close-eyes';

  const uIrisColor: N = uniform(new THREE.Color(irisHex));
  const uLightDir: N = uniform(new THREE.Vector3(-0.55, 0.45, 0.7).normalize());
  const uLightColor: N = uniform(new THREE.Color(0xfff5e8));
  const uGaze: N = uniform(new THREE.Vector2(0, 0));

  // Front cap sphere mesh (radius = fitted socket eyeball radius, crisp 36 x 28 tessellation).
  const makeEyeGeo = (socket: EyeSocketInfo): THREE.BufferGeometry => {
    const segU = 36, segV = 28;
    const pos: number[] = [];
    const loc: number[] = [];
    const sideAttr: number[] = [];
    const idx: number[] = [];
    for (let r = 0; r <= segV; r++) {
      const v = (r / segV - 0.5) * 2 * 52 * (Math.PI / 180);
      const cv = Math.cos(v), sv = Math.sin(v);
      for (let i = 0; i <= segU; i++) {
        const h = (i / segU - 0.5) * 2 * 64 * (Math.PI / 180);
        const dx = Math.sin(h) * cv;
        const dy = sv;
        const dz = Math.cos(h) * cv;
        // Subtle cornea bulge on front limbal cap (~0.4 mm real relief scaled to socket radius).
        const rAng = Math.sqrt(dx * dx + dy * dy);
        const bulge = Math.max(0, 1 - (rAng / 0.36) ** 2) ** 1.4 * 0.042 * socket.radius;
        const R = socket.radius + bulge;
        pos.push(socket.center.x + dx * R, socket.center.y + dy * R, socket.center.z + dz * R);
        loc.push(dx, dy, dz);
        sideAttr.push(socket.side);
      }
    }
    for (let r = 0; r < segV; r++) {
      for (let i = 0; i < segU; i++) {
        const a = r * (segU + 1) + i;
        const c = a + segU + 1;
        idx.push(a, a + 1, c, a + 1, c + 1, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aEyeDir', new THREE.Float32BufferAttribute(loc, 3));
    g.setAttribute('aSide', new THREE.Float32BufferAttribute(sideAttr, 1));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  // Shader evaluates cornea refraction (IOR 1.336) onto recessed concave iris plane.
  const eyeDir: N = varying(normalize(attribute('aEyeDir', 'vec3')));
  const side: N = varying(attribute('aSide', 'float'));
  const gX = uGaze.x;
  const gY = uGaze.y;
  const forward = normalize(vec3(sin(gX).mul(cos(gY)), sin(gY), cos(gX).mul(cos(gY))));

  // Local tangent basis around the optical axis (gaze direction).
  const rightAx = normalize(vec3(cos(gX), float(0.0), sin(gX).negate()));
  const upAx = normalize(vec3(sin(gX).negate().mul(sin(gY)), cos(gY), cos(gX).negate().mul(sin(gY))));

  // Surface coordinates relative to optical axis.
  const u0 = dot(eyeDir, rightAx);
  const v0 = dot(eyeDir, upAx);
  const rho = length(vec2(u0, v0));

  // Iris angular radius slightly larger for warm expressive adult portraits with clean limbal definition.
  const irisR = float(0.525);
  const insideCornea = float(1.0).sub(smoothstep(irisR.sub(0.022), irisR.add(0.016), rho));

  // Refract incoming view ray through curved cornea dome (`IOR = 1.336` aqueous humor).
  const Vworld = normalize(cameraPosition.sub(positionWorld));
  const Nworld = normalize(normalWorld);
  // Express view-to-surface tilt in local optical-axis frame for clean refraction parallax.
  const vDotN = clamp(dot(Vworld, Nworld), 0.1, 1.0);
  const Vlocal = normalize(vec3(dot(Vworld, rightAx), dot(Vworld, upAx), max(vDotN, float(0.15))));
  // Snell's law: bend incoming ray inward onto recessed iris plane (`depth ≈ 0.24` of ball radius).
  const refractDir = refract(Vlocal.negate(), normalize(vec3(u0.mul(1.8), v0.mul(1.8), float(1.0))), float(1.0 / 1.336));
  const chamberDepth = float(0.22);
  const irisXY = vec2(u0, v0).add(refractDir.xy.mul(chamberDepth.div(max(refractDir.z.negate(), float(0.25)))));
  const rIris = length(irisXY).div(irisR);
  const ang = atan(irisXY.y, irisXY.x);

  // Layered radial stroma fibers + collarette ridge + crypt openings + warm inner melanin ring.
  const fiber1 = mx_noise_float(vec3(cos(ang).mul(11.0).add(irisXY.x.mul(6.0)), sin(ang).mul(11.0).add(irisXY.y.mul(6.0)), rIris.mul(2.4)));
  const fiber2 = mx_noise_float(vec3(cos(ang).mul(26.0), sin(ang).mul(26.0), rIris.mul(6.0).add(3.7)));
  const crypts = smoothstep(0.42, 0.72, mx_noise_float(vec3(cos(ang).mul(7.5), sin(ang).mul(7.5), rIris.mul(4.5).add(9.2))));
  const stroma = clamp(fiber1.mul(0.55).add(fiber2.mul(0.45)).add(0.55), 0.25, 1.25);

  const pupilR = float(0.305);
  const pupilMask = float(1.0).sub(smoothstep(pupilR.sub(0.03), pupilR.add(0.04), rIris));
  const collarette = exp(rIris.sub(0.48).div(0.08).pow2().negate());
  const limbal = smoothstep(0.80, 1.01, rIris);

  // Warm amber/hazel ring around pupil/collarette + cooler darker outer stroma.
  const irisInnerCol = uIrisColor.mul(vec3(1.52, 1.24, 0.88)).mul(stroma.mul(0.95).add(0.2));
  const irisOuterCol = uIrisColor.mul(vec3(0.72, 0.78, 0.86)).mul(stroma.mul(0.85).add(0.25));
  const irisBase = mix(irisInnerCol, irisOuterCol, smoothstep(0.38, 0.88, rIris))
    .mul(float(1.0).sub(crypts.mul(0.45)))
    .add(uIrisColor.mul(collarette.mul(0.34)));
  // Corneal focusing caustic: bright crescent on iris opposite the key light direction!
  const lLocal = normalize(vec2(dot(uLightDir, rightAx), dot(uLightDir, upAx)));
  const causticSide = clamp(dot(normalize(irisXY.add(vec2(1e-4))), lLocal.negate()), 0.0, 1.0);
  const causticGlow = pow(causticSide, 2.2).mul(smoothstep(pupilR, 0.56, rIris)).mul(float(1.0).sub(limbal)).mul(0.55);
  const irisLit = irisBase.mul(float(1.0).add(uLightColor.mul(causticGlow)));
  // Deep crisp dark limbal ring + glossy black pupil (vital for lively natural portraits!).
  const limbalCrisp = smoothstep(0.75, 0.99, rIris);
  const irisFinal = mix(irisLit.mul(mix(1.0, 0.10, limbalCrisp)), vec3(0.006, 0.006, 0.008), pupilMask);

  // Sclera: warm ivory with subtle vascular corner blush + fine branching capillary veins.
  const distLimbus = max(rho.sub(irisR), 0.0);
  const innerCorner = clamp(side.negate().mul(eyeDir.x), 0.0, 1.0);
  const cornerRed = smoothstep(0.46, 0.94, abs(eyeDir.x)).mul(0.42).add(smoothstep(0.36, 0.84, innerCorner).mul(0.18));
  const veinNoise = abs(mx_noise_float(vec3(eyeDir.x.mul(14.0), eyeDir.y.mul(16.0), side.mul(3.1))));
  const veinThin = float(1.0).sub(smoothstep(0.0, 0.085, veinNoise)).mul(smoothstep(0.04, 0.34, distLimbus)).mul(smoothstep(0.32, 0.78, abs(eyeDir.x)));
  const scleraBase = mix(vec3(0.84, 0.81, 0.77), vec3(0.76, 0.56, 0.52), cornerRed)
    .mul(mix(vec3(1.0), vec3(0.68, 0.24, 0.24), veinThin.mul(0.35)))
    .mul(mix(0.84, 1.0, smoothstep(0.0, 0.09, distLimbus)));

  // Soft upper-eyelid shadow & AO draping gently without killing iris sparkle under soft front-side studio light.
  const lidY = eyeDir.y.sub(eyeDir.x.pow2().mul(0.10));
  const upperShadow = mix(float(0.46), float(1.0), float(1.0).sub(smoothstep(0.02, 0.34, lidY)));
  const lowerAO = mix(float(0.80), float(1.0), smoothstep(-0.34, -0.10, lidY));
  const eyeCol = mix(scleraBase, irisFinal, insideCornea).mul(upperShadow).mul(lowerAO);

  // Clear small studio window catchlight reflected crisply off each cornea dome!
  const R = reflect(Vworld.negate(), Nworld);
  const winDir: N = normalize(uLightDir.add(vec3(0.06, 0.16, 0.28)));
  const winR = normalize(cross(vec3(0.0, 1.0, 0.0), winDir));
  const winU = normalize(cross(winDir, winR));
  const winX = abs(dot(R, winR));
  const winY = abs(dot(R, winU));
  const winZ = dot(R, winDir);
  const winBox = float(1.0).sub(smoothstep(0.065, 0.095, winX))
    .mul(float(1.0).sub(smoothstep(0.095, 0.130, winY)))
    .mul(smoothstep(0.95, 0.985, winZ));
  const fillCatch = smoothstep(0.972, 0.996, dot(R, normalize(vec3(0.55, 0.36, 0.72)))).mul(0.48);
  const lowerMeniscus = exp(eyeDir.y.add(0.26).div(0.022).pow2().negate()).mul(smoothstep(0.62, 0.12, abs(eyeDir.x))).mul(0.07);
  const catchlight = uLightColor.mul(winBox.mul(2.1).add(fillCatch).add(lowerMeniscus.mul(0.45))).mul(upperShadow.mul(0.5).add(0.5));

  const material = new THREE.MeshPhysicalNodeMaterial();
  material.name = 'face-close-eye-optics';
  material.colorNode = vec4(eyeCol, 1.0);
  material.roughnessNode = mix(float(0.065), float(0.025), insideCornea);
  material.metalnessNode = float(0.0);
  material.ior = 1.376;
  material.clearcoatNode = float(1.0);
  material.clearcoatRoughnessNode = float(0.025);
  material.emissiveNode = catchlight;
  void forward;

  const leftGeo = makeEyeGeo(leftEye);
  const rightGeo = makeEyeGeo(rightEye);
  const leftMesh = new THREE.Mesh(leftGeo, material);
  const rightMesh = new THREE.Mesh(rightGeo, material);
  leftMesh.name = 'eye-left';
  rightMesh.name = 'eye-right';
  leftMesh.castShadow = rightMesh.castShadow = false;
  leftMesh.receiveShadow = rightMesh.receiveShadow = false;
  group.add(leftMesh, rightMesh);

  // Subtle translucent wet tear-film meniscus nestled tightly along lower eyelid rim (never stark white!).
  const meniscusMat = new THREE.MeshPhysicalNodeMaterial({
    color: new THREE.Color(0xa86c66),
    roughness: 0.03,
    metalness: 0.0,
    ior: 1.336,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    transparent: true,
    opacity: 0.20,
    depthWrite: false,
  });
  const meniscusGeos: THREE.BufferGeometry[] = [];
  for (const sock of [leftEye, rightEye]) {
    if (sock.lowerLid.length >= 3) {
      const curvePts = sock.lowerLid.map((p) => new THREE.Vector3(p.x, p.y + 0.00018, p.z - 0.00072));
      const curve = new THREE.CatmullRomCurve3(curvePts);
      const tube = new THREE.TubeGeometry(curve, 18, 0.00028, 6, false);
      meniscusGeos.push(tube);
      const mesh = new THREE.Mesh(tube, meniscusMat);
      mesh.name = sock.side > 0 ? 'tear-meniscus-left' : 'tear-meniscus-right';
      group.add(mesh);
    }
  }

  return {
    group,
    material,
    setIrisColor(hex) {
      uIrisColor.value.set(hex);
    },
    setGaze(yawRad, pitchRad) {
      uGaze.value.set(yawRad, pitchRad);
    },
    setLight(dir, color) {
      uLightDir.value.copy(dir).normalize();
      uLightColor.value.set(color);
    },
    dispose() {
      leftGeo.dispose();
      rightGeo.dispose();
      material.dispose();
      for (const g of meniscusGeos) g.dispose();
      meniscusMat.dispose();
    },
  };
}
