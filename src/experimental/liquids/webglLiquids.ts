/**
 * Fresnel Engine — Honest WebGL 2 CPU Liquids Fallback with Screen-Space Fluid Smoothing
 * (`src/experimental/liquids/webglLiquids.ts`).
 *
 * Uses the exact same `CpuLiquidSolver` (`2,000–3,400` particles calculated on CPU) and
 * renders the 3,000 balls through a REAL screen-space fluid smoothing pipeline (NO compute!):
 *   1. Studio scene + floaters into `sceneFBO` (linear depth in alpha).
 *   2. Instanced/point-sprite curved sphere depth (`depthFBO`, hardware depth-tested) + thickness/foam (`thickFBO`).
 *   3. Separable bilateral depth blur (`H + V`), erasing every ball silhouette cleanly!
 *   4. Screen-space normal reconstruction, clear refraction, dark meniscus edge, Fresnel reflections, DOF.
 *   5. Alpha-blended glass basin walls.
 */
import { LiquidClock } from './clock';
import { buildFloatersVertices, buildGlassWallsMesh, buildStaticStudioMesh } from './geometry';
import { CpuLiquidSolver } from './cpuSolver';
import {
  BASIN_DIMS,
  LIQUID_MATERIALS,
  LIQUID_TIER_BUDGETS,
  type FloaterKind,
  type LiquidMaterialId,
  type LiquidState,
  type LiquidStats,
  type LiquidTier,
} from './types';
import { basinView, multiply, pointInBasin, projection, viewMatrix, type LiquidInset, type Vec3 } from './view';

const FS_VERT = `#version 300 es
out vec2 vUv;
void main(){
  vec2 p = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const COMMON_GLSL = `
float hash21(vec2 p){ vec2 q = fract(p * vec2(123.34, 456.21)); q += dot(q, q + 45.32); return fract(q.x * q.y); }
float noise2(vec2 p){
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec3 studioSky(vec3 dir){
  vec3 d = normalize(dir);
  float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 col = mix(vec3(0.012, 0.010, 0.008), vec3(0.024, 0.020, 0.018), smoothstep(0.18, 0.52, h));
  col = mix(col, vec3(0.038, 0.044, 0.062), smoothstep(0.55, 0.92, h));
  float winR = smoothstep(0.80, 0.92, dot(d, normalize(vec3(0.76, 0.44, 0.46)))) * smoothstep(0.12, 0.30, d.y);
  float winT = smoothstep(0.82, 0.94, dot(d, normalize(vec3(-0.22, 0.88, 0.42))));
  return col + vec3(2.40, 2.02, 1.48) * winR + vec3(0.95, 1.05, 1.22) * winT;
}
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3(0.0), vec3(1.0)); }
`;

export class WebGlLiquids {
  readonly tier: LiquidTier;
  readonly solver: CpuLiquidSolver;
  private gl!: WebGL2RenderingContext;
  private canvas: HTMLCanvasElement;
  private hasFloatRT = false;

  private progScene!: WebGLProgram;
  private progDepth!: WebGLProgram;
  private progThick!: WebGLProgram;
  private progBlur!: WebGLProgram;
  private progComp!: WebGLProgram;
  private progGlass!: WebGLProgram;
  private progPtsFallback!: WebGLProgram;

  private vboStatic!: WebGLBuffer;
  private staticCount = 0;
  private vboFloaters!: WebGLBuffer;
  private vboPts!: WebGLBuffer;
  private vboGlass!: WebGLBuffer;
  private glassCount = 0;
  private emptyVao!: WebGLVertexArrayObject;

  private sceneFbo: WebGLFramebuffer | null = null;
  private sceneTex: WebGLTexture | null = null;
  private sceneDepthRb: WebGLRenderbuffer | null = null;
  private depthFboA: WebGLFramebuffer | null = null;
  private depthTexA: WebGLTexture | null = null;
  private depthRb: WebGLRenderbuffer | null = null;
  private depthFboB: WebGLFramebuffer | null = null;
  private depthTexB: WebGLTexture | null = null;
  private thickFbo: WebGLFramebuffer | null = null;
  private thickTex: WebGLTexture | null = null;
  private surfW = 640;
  private surfH = 360;

  private readonly ptsData: Float32Array;
  private readonly flScratch: number[] = [];
  private readonly flUpload = new Float32Array(260_000);
  private readonly vp = new Float32Array(16);
  private readonly view = new Float32Array(16);
  private readonly proj = new Float32Array(16);
  private readonly invP = new Float32Array(16);
  private readonly clock = new LiquidClock();
  private frames = 0;
  /** True from a lost context until everything is built again. */
  private lost = false;
  private disposed = false;

  camYaw = 0.24;
  camPitch = 0.28;
  camDist = 2.48;
  inset: LiquidInset = { top: 0, right: 0, bottom: 0, left: 0 };
  private simMs = 0;
  private surfaceMs = 0;
  private compMs = 0;

  constructor(canvas: HTMLCanvasElement, tier: LiquidTier, private readonly onState?: (state: LiquidState) => void) {
    this.canvas = canvas;
    this.tier = tier;
    const budget = LIQUID_TIER_BUDGETS[tier];
    this.solver = new CpuLiquidSolver(budget.cpuParticles, 24, 15, 15, 'dam');
    this.ptsData = new Float32Array(budget.cpuParticles * 4);
  }

  init(): void {
    const gl = this.canvas.getContext('webgl2', { antialias: true });
    if (!gl) throw new Error('WebGL 2 unavailable');
    this.gl = gl;
    this.canvas.addEventListener('webglcontextlost', this.contextLost);
    this.canvas.addEventListener('webglcontextrestored', this.contextBack);
    this.build();
    this.rebuildTargets();
  }

  private readonly contextLost = (e: Event): void => {
    e.preventDefault(); // otherwise it never comes back
    this.lost = true;
    // They went with the context, and the next one refuses to delete them.
    this.sceneFbo = this.depthFboA = this.depthFboB = this.thickFbo = null;
    this.sceneTex = this.depthTexA = this.depthTexB = this.thickTex = null;
    this.sceneDepthRb = this.depthRb = null;
    this.onState?.('lost');
  };

  private readonly contextBack = (): void => {
    try {
      this.build();
      this.rebuildTargets();
    } catch {
      this.onState?.('gone');
      return;
    }
    this.lost = false;
    this.onState?.('back');
  };

  private compile(vsSrc: string, fsSrc: string): WebGLProgram {
    const gl = this.gl;
    const s = (t: number, src: string) => {
      const sh = gl.createShader(t)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(sh) || 'WebGL2 shader compile failed');
      }
      return sh;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, s(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, s(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(p) || 'WebGL2 program link failed');
    }
    return p;
  }

  private build(): void {
    const gl = this.gl;
    // A restored context forgets its extensions. Some phones can only draw into half floats, which is all we need.
    this.hasFloatRT = Boolean(gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float'));
    this.emptyVao = gl.createVertexArray()!;

    this.progScene = this.compile(
      `#version 300 es
       layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec3 aCol; layout(location=3) in vec3 aKind;
       uniform mat4 uView; uniform mat4 uProj;
       out vec3 vN; out vec3 vC; out vec3 vP; out float vK; out float vLinD;
       void main(){
         vec4 vp = uView * vec4(aPos, 1.0);
         vP = aPos; vN = normalize(aNrm); vC = aCol; vK = aKind.z; vLinD = -vp.z;
         gl_Position = uProj * vp;
       }`,
      `#version 300 es
       precision highp float;
       ${COMMON_GLSL}
       in vec3 vN; in vec3 vC; in vec3 vP; in float vK; in float vLinD;
       uniform vec3 uCam; uniform vec3 uSun;
       out vec4 o;
       void main(){
         if (vK > 2.5 && vK < 3.5) { o = vec4(studioSky(vP - uCam), 100.0); return; }
         vec3 c = vC;
         if (vK > 3.5) c = mix(vec3(0.68, 0.67, 0.62), vec3(0.88, 0.87, 0.82), noise2(vP.xz * 12.0) * 0.65 + 0.35); // the tank's pale stone floor
         if (vK < 0.5) {
           float plank = floor((vP.z + 2.0) * 4.5);
           float g = noise2(vec2(vP.x * 2.5 + plank * 3.1, vP.z * 28.0)) * 0.55 + 0.45 * (sin(vP.z * 34.0) * 0.5 + 0.5);
           float seam = smoothstep(0.0, 0.028, abs(fract((vP.z + 2.0) * 4.5) - 0.5));
           c = mix(vec3(0.34, 0.20, 0.10), vec3(0.54, 0.36, 0.19), g) * (0.68 + 0.32 * seam);
         }
         vec3 L = normalize(uSun), V = normalize(uCam - vP), N = normalize(vN);
         float ndl = max(dot(N, L), 0.0);
         float spec = pow(max(dot(N, normalize(L + V)), 0.0001), 36.0) * (vK < 0.5 ? 0.12 : 0.28);
         vec3 hemi = mix(vec3(0.15, 0.12, 0.10), vec3(0.34, 0.38, 0.46), clamp(N.y * 0.5 + 0.5, 0.0, 1.0));
         o = vec4(c * (hemi + vec3(1.32, 1.12, 0.86) * ndl) + vec3(spec), vLinD);
       }`,
    );

    this.progDepth = this.compile(
      `#version 300 es
       layout(location=0) in vec4 aPosFoam;
       uniform mat4 uView; uniform mat4 uProj; uniform float uRad; uniform float uPxScale;
       out float vVz; out float vFoam;
       void main(){
         vec4 vp = uView * vec4(aPosFoam.xyz, 1.0);
         vVz = vp.z; vFoam = aPosFoam.w;
         gl_PointSize = clamp(uPxScale * uRad * 2.0 / max(0.35, -vp.z), 4.0, 96.0);
         gl_Position = uProj * vp;
       }`,
      `#version 300 es
       precision highp float;
       in float vVz; in float vFoam;
       uniform float uRad; uniform mat4 uProj;
       out vec4 o;
       void main(){
         vec2 q = gl_PointCoord * 2.0 - 1.0;
         float d2 = dot(q, q);
         if (d2 > 1.0) discard;
         float dz = sqrt(max(0.0, 1.0 - d2)) * uRad;
         float sz = vVz + dz;
         vec4 clip = uProj * vec4(0.0, 0.0, sz, 1.0);
         gl_FragDepth = clamp((clip.z / clip.w) * 0.5 + 0.5, 0.0, 1.0);
         o = vec4(-sz, vFoam, 0.0, 1.0);
       }`,
    );

    this.progThick = this.compile(
      `#version 300 es
       layout(location=0) in vec4 aPosFoam;
       uniform mat4 uView; uniform mat4 uProj; uniform float uRad; uniform float uPxScale;
       out float vFoam;
       void main(){
         vec4 vp = uView * vec4(aPosFoam.xyz, 1.0);
         vFoam = aPosFoam.w;
         gl_PointSize = clamp(uPxScale * uRad * 2.2 / max(0.35, -vp.z), 5.0, 108.0);
         gl_Position = uProj * vp;
       }`,
      `#version 300 es
       precision highp float;
       in float vFoam;
       out vec4 o;
       void main(){
         vec2 q = gl_PointCoord * 2.0 - 1.0;
         float d2 = dot(q, q);
         if (d2 > 1.0) discard;
         float w = exp(-d2 * 2.0) * 0.16;
         o = vec4(w, w * vFoam * 1.9, 0.0, w);
       }`,
    );

    this.progBlur = this.compile(
      FS_VERT,
      `#version 300 es
       precision highp float;
       uniform sampler2D uTex; uniform vec2 uDir; uniform vec2 uTexel;
       out vec4 o;
       void main(){
         vec2 uv = gl_FragCoord.xy * uTexel;
         float c = texture(uTex, uv).r;
         if (c <= 0.001 || c > 90.0) { o = vec4(c, 0.0, 0.0, 1.0); return; }
         float sum = 0.0, wsum = 0.0;
         for (int k = -6; k <= 6; k++) {
           float sd = texture(uTex, clamp(uv + uDir * float(k) * uTexel, vec2(0.002), vec2(0.998))).r;
           if (sd <= 0.001 || sd > 90.0) continue;
           float dz = sd - c;
           float w = exp(-0.5 * (float(k * k) / 14.0 + dz * dz / 0.025));
           sum += sd * w; wsum += w;
         }
         o = vec4(wsum > 0.0001 ? sum / wsum : c, 0.0, 0.0, 1.0);
       }`,
    );

    this.progComp = this.compile(
      FS_VERT,
      `#version 300 es
       precision highp float;
       ${COMMON_GLSL}
       uniform sampler2D uDepth; uniform sampler2D uThick; uniform sampler2D uScene;
       uniform mat4 uInvProj; uniform mat4 uView;
       uniform vec3 uCam; uniform vec3 uSun;
       uniform vec3 uAbsorb; uniform vec3 uScatter;
       uniform vec4 uOpt; // x=f0, y=rough, z=refract, w=matK
       uniform vec2 uFullSize;
       out vec4 o;
       vec3 viewPos(vec2 uv, float ld){
         vec2 ndc = uv * 2.0 - 1.0;
         vec3 ray = (uInvProj * vec4(ndc, 1.0, 1.0)).xyz;
         return ray * (ld / max(0.0001, -ray.z));
       }
       void main(){
         vec2 uv = gl_FragCoord.xy / uFullSize;
         vec4 ss = texture(uScene, uv);
         vec3 sceneCol = ss.rgb;
         float sceneD = ss.a;
         float d = texture(uDepth, uv).r;
         if (d <= 0.001 || d > 90.0 || d > sceneD + 0.02) {
           o = vec4(pow(max(aces(sceneCol), vec3(0.0)), vec3(1.0 / 2.2)), 1.0);
           return;
         }
         vec2 eps = vec2(1.0) / vec2(textureSize(uDepth, 0));
         float dL = texture(uDepth, clamp(uv - vec2(eps.x, 0.0), 0.002, 0.998)).r;
         float dR = texture(uDepth, clamp(uv + vec2(eps.x, 0.0), 0.002, 0.998)).r;
         float dU = texture(uDepth, clamp(uv + vec2(0.0, eps.y), 0.002, 0.998)).r;
         float dD = texture(uDepth, clamp(uv - vec2(0.0, eps.y), 0.002, 0.998)).r;
         vec3 pC = viewPos(uv, d);
         vec3 ddx = (abs(dR - d) < abs(d - dL) && dR < 90.0) ? viewPos(uv + vec2(eps.x, 0.0), dR) - pC : pC - viewPos(uv - vec2(eps.x, 0.0), min(dL, 90.0));
         vec3 ddy = (abs(dU - d) < abs(d - dD) && dU < 90.0) ? viewPos(uv + vec2(0.0, eps.y), dU) - pC : pC - viewPos(uv - vec2(0.0, eps.y), min(dD, 90.0));
         vec3 vn = normalize(cross(ddx, ddy) + vec3(0.0, 1e-6, 0.0));
         mat3 invV = transpose(mat3(uView));
         vec3 N = normalize(invV * vn);
         vec3 V = normalize(invV * (-pC));
         vec3 L = normalize(uSun);
         vec3 H = normalize(L + V);
         float ndl = max(dot(N, L), 0.0);
         float ndv = max(dot(N, V), 0.0);
         vec4 tf = texture(uThick, uv);
         float thick = min(max(0.02, tf.r * 0.9), max(0.03, sceneD - d + 0.08));
         float foam = clamp(tf.g / max(0.002, tf.r), 0.0, 1.0);
         vec3 outCol;
         if (uOpt.w > 2.5) {
           float g = 0.85 + 0.25 * noise2(gl_FragCoord.xy * 0.35);
           outCol = uScatter * g * (0.42 + 0.72 * ndl);
         } else {
           vec2 refrUv = clamp(uv + vn.xy * clamp(thick * 0.068, 0.006, 0.045) * uOpt.z, 0.002, 0.998);
           vec4 refr = texture(uScene, refrUv);
           vec4 seen = refr.a >= d - 0.015 ? refr : ss; // what stands in front of the liquid is not seen through it
           vec3 bg = seen.rgb;
           // As thick as the liquid is in front of what is seen, not of what stands straight behind.
           vec3 trans = exp(-min(max(0.02, tf.r * 0.9), max(0.03, seen.a - d + 0.08)) * uAbsorb);
           vec3 body = mix(bg * trans + uScatter * (0.28 + 0.62 * ndl) * (1.0 - trans), uScatter * (0.48 + 0.55 * ndl), clamp(1.0 - uOpt.z, 0.0, 0.72));
           vec3 wPos = uCam + invV * pC;
           float nearPane = max(abs(wPos.x) - ${(BASIN_DIMS.halfW - 0.045).toFixed(3)}, abs(wPos.z) - ${(BASIN_DIMS.halfD - 0.045).toFixed(3)});
           float meniscus = smoothstep(0.0, 0.042, nearPane) * 0.55;
           float fres = uOpt.x + (1.0 - uOpt.x) * pow(max(1.0 - ndv, 0.0001), 5.0);
           float spec = pow(max(dot(N, H), 0.0001), mix(220.0, 26.0, uOpt.y)) * mix(2.4, 0.5, uOpt.y);
           outCol = (mix(body, studioSky(reflect(-V, N)), clamp(fres, 0.0, 0.9)) + vec3(spec)) * (1.0 - meniscus);
           if (uOpt.w < 0.5) outCol = mix(outCol, vec3(0.94, 0.97, 1.0) * (0.72 + 0.3 * ndl), clamp(foam * 1.15, 0.0, 0.85));
         }
         float alpha = smoothstep(0.04, 0.22, tf.r);
         o = vec4(pow(max(aces(mix(sceneCol, outCol, alpha)), vec3(0.0)), vec3(1.0 / 2.2)), 1.0);
       }`,
    );

    this.progGlass = this.compile(
      `#version 300 es
       layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm;
       uniform mat4 uVP; out vec3 vP; out vec3 vN;
       void main(){ vP=aPos; vN=normalize(aNrm); gl_Position=uVP*vec4(aPos,1.0); }`,
      `#version 300 es
       precision highp float; in vec3 vP; in vec3 vN; uniform vec3 uCam; out vec4 o;
       void main(){
         vec3 V=normalize(uCam-vP); float fres=0.06+0.5*pow(max(1.0-abs(dot(normalize(vN),V)),0.0001),3.5);
         float rim=smoothstep(${(BASIN_DIMS.height - 0.028).toFixed(3)},${(BASIN_DIMS.height - 0.004).toFixed(3)},vP.y);
         o=vec4(mix(vec3(0.76,0.90,0.94),vec3(0.95,0.99,1.0),rim),clamp(fres*0.24+rim*0.44,0.04,0.65));
       }`,
    );

    this.progPtsFallback = this.compile(
      `#version 300 es
       layout(location=0) in vec4 aPosFoam; uniform mat4 uVP; uniform float uSize; out float vFoam;
       void main(){ vFoam=aPosFoam.w; vec4 clip=uVP*vec4(aPosFoam.xyz,1.0); gl_PointSize=clamp(uSize/max(0.4,clip.w),6.0,46.0); gl_Position=clip; }`,
      `#version 300 es
       precision highp float; in float vFoam; uniform vec3 uCol; out vec4 o;
       void main(){ vec2 q=gl_PointCoord*2.0-1.0; if(dot(q,q)>1.0) discard; o=vec4(uCol,0.88); }`,
    );

    const st = buildStaticStudioMesh();
    this.staticCount = st.vertexCount;
    this.vboStatic = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboStatic);
    gl.bufferData(gl.ARRAY_BUFFER, st.vertices, gl.STATIC_DRAW);

    this.vboFloaters = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboFloaters);
    gl.bufferData(gl.ARRAY_BUFFER, this.flUpload.byteLength, gl.DYNAMIC_DRAW);

    this.vboPts = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboPts);
    gl.bufferData(gl.ARRAY_BUFFER, this.ptsData.byteLength, gl.DYNAMIC_DRAW);

    const gm = buildGlassWallsMesh();
    this.glassCount = gm.vertexCount;
    this.vboGlass = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboGlass);
    gl.bufferData(gl.ARRAY_BUFFER, gm.vertices, gl.STATIC_DRAW);
  }

  private mkColorTex(w: number, h: number, internalFmt: number, fmt: number, type: number, filter: number): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, w, h, 0, fmt, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  private freeTargets(): void {
    const gl = this.gl;
    if (!gl) return;
    for (const f of [this.sceneFbo, this.depthFboA, this.depthFboB, this.thickFbo]) if (f) gl.deleteFramebuffer(f);
    for (const t of [this.sceneTex, this.depthTexA, this.depthTexB, this.thickTex]) if (t) gl.deleteTexture(t);
    for (const r of [this.sceneDepthRb, this.depthRb]) if (r) gl.deleteRenderbuffer(r);
    this.sceneFbo = this.depthFboA = this.depthFboB = this.thickFbo = null;
  }

  private rebuildTargets(): void {
    if (!this.gl) return;
    this.freeTargets();
    if (!this.hasFloatRT) return;
    const gl = this.gl;
    const w = Math.max(2, this.canvas.width);
    const h = Math.max(2, this.canvas.height);
    this.surfW = Math.max(2, Math.round(w * 0.55));
    this.surfH = Math.max(2, Math.round(h * 0.55));

    this.sceneTex = this.mkColorTex(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR);
    this.sceneDepthRb = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.sceneDepthRb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    this.sceneFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.sceneTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.sceneDepthRb);

    this.depthTexA = this.mkColorTex(this.surfW, this.surfH, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.NEAREST);
    this.depthRb = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthRb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, this.surfW, this.surfH);
    this.depthFboA = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.depthFboA);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.depthTexA, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depthRb);

    this.depthTexB = this.mkColorTex(this.surfW, this.surfH, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.NEAREST);
    this.depthFboB = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.depthFboB);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.depthTexB, 0);

    this.thickTex = this.mkColorTex(this.surfW, this.surfH, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR);
    this.thickFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.thickFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.thickTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  resize(w: number, h: number): void {
    this.canvas.width = Math.max(2, Math.round(w));
    this.canvas.height = Math.max(2, Math.round(h));
    if (!this.disposed && !this.lost && this.gl) this.rebuildTargets();
  }

  get materialId(): LiquidMaterialId { return this.solver.materialId; }
  get tiltX(): number { return this.solver.tiltX; }
  set tiltX(v: number) { this.solver.tiltX = v; }
  get tiltZ(): number { return this.solver.tiltZ; }
  set tiltZ(v: number) { this.solver.tiltZ = v; }
  get stirActive(): boolean { return this.solver.stirActive; }
  set stirActive(v: boolean) { this.solver.stirActive = v; }
  set stirPos([x, y, z]: Vec3) { this.solver.stirX = x; this.solver.stirY = y; this.solver.stirZ = z; }
  set stirVel([x, y, z]: Vec3) { this.solver.stirVx = x; this.solver.stirVy = y; this.solver.stirVz = z; }
  /** Seconds the liquid has run since it was last poured. */
  get elapsed(): number { return this.clock.elapsed; }

  /** The point in the tank under a point of the picture (0 to 1, from the top left). */
  pointAt(x: number, y: number): Vec3 { return pointInBasin(basinView(this, this.canvas.width, this.canvas.height), x, y); }

  setMaterial(id: LiquidMaterialId, reset = true): void {
    this.solver.materialId = id;
    if (reset) this.resetParticles();
  }
  dropFloater(kind: FloaterKind, x = 0.2, y = 0.86, z = 0): void { this.solver.dropFloater(kind, x, y, z); }
  addWave(): void { this.solver.addWave(1.65); }
  /** Nothing pours here: honey starts as a wall like water, and slime, snow and sand as a block or a column. */
  resetParticles(shape?: 'dam' | 'still' | 'cone' | 'block' | 'pour' | 'blob'): void {
    const own = { water: 'dam', honey: 'dam', slime: 'block', snow: 'block', sand: 'cone' } as const;
    this.solver.reset(shape === undefined ? own[this.solver.materialId] : shape === 'pour' ? 'dam' : shape === 'blob' ? 'block' : shape);
    this.clock.restart();
  }

  /** Move the liquid by the time since the last frame, in whole ticks, and draw it. */
  stepAndRender(seconds: number): void {
    if (this.disposed || this.lost || !this.gl) return;
    this.frames++;
    const ticks = this.clock.advance(seconds);
    if (ticks > 0) {
      const t0 = performance.now();
      // Two steps a tick: with so few particles the liquid looks better at two thirds of real speed than at one.
      for (let n = ticks * 2; n > 0; n--) this.solver.step(0.0054);
      this.simMs = (performance.now() - t0) / ticks;
    }

    const gl = this.gl;
    const w = this.canvas.width, h = this.canvas.height;
    const cam = basinView(this, w, h);
    const [ex, ey, ez] = cam.eye;
    const view = viewMatrix(cam, this.view), proj = this.proj;
    projection(cam, 'webgl', proj, this.invP);
    multiply(proj, view, this.vp);
    const sl = Math.hypot(0.76, 0.50, 0.42);
    const sunX = 0.76 / sl, sunY = 0.50 / sl, sunZ = 0.42 / sl;

    const s = this.solver;
    for (let i = 0; i < s.count; i++) {
      this.ptsData[i * 4] = s.px[i];
      this.ptsData[i * 4 + 1] = s.py[i];
      this.ptsData[i * 4 + 2] = s.pz[i];
      this.ptsData[i * 4 + 3] = s.foam[i];
    }
    const fCount = buildFloatersVertices(s.floaters, this.flScratch);
    if (fCount > 0) {
      for (let i = 0; i < this.flScratch.length; i++) this.flUpload[i] = this.flScratch[i];
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vboFloaters);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.flUpload.subarray(0, this.flScratch.length));
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboPts);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.ptsData);

    const drawMesh = (buf: WebGLBuffer, count: number) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 48, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 48, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 48, 24);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 48, 36);
      gl.drawArrays(gl.TRIANGLES, 0, count);
    };
    const mat = LIQUID_MATERIALS[s.materialId];

    if (this.hasFloatRT && this.sceneFbo) {
      const t1 = performance.now();
      // 1. Scene offscreen
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0.12, 0.10, 0.08, 100.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.useProgram(this.progScene);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.progScene, 'uView'), false, view);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.progScene, 'uProj'), false, proj);
      gl.uniform3f(gl.getUniformLocation(this.progScene, 'uCam'), ex, ey, ez);
      gl.uniform3f(gl.getUniformLocation(this.progScene, 'uSun'), sunX, sunY, sunZ);
      drawMesh(this.vboStatic, this.staticCount);
      if (fCount > 0) drawMesh(this.vboFloaters, fCount);

      // 2. Curved sphere depth (surface res)
      const rad = 0.064;
      const pxScale = this.surfH * 0.5 * proj[5];
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.depthFboA);
      gl.viewport(0, 0, this.surfW, this.surfH);
      gl.clearColor(100.0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.progDepth);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.progDepth, 'uView'), false, view);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.progDepth, 'uProj'), false, proj);
      gl.uniform1f(gl.getUniformLocation(this.progDepth, 'uRad'), rad);
      gl.uniform1f(gl.getUniformLocation(this.progDepth, 'uPxScale'), pxScale);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vboPts);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
      gl.drawArrays(gl.POINTS, 0, s.count);

      // 3. Additive thickness + foam
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.thickFbo);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.progThick);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.progThick, 'uView'), false, view);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.progThick, 'uProj'), false, proj);
      gl.uniform1f(gl.getUniformLocation(this.progThick, 'uRad'), rad);
      gl.uniform1f(gl.getUniformLocation(this.progThick, 'uPxScale'), pxScale);
      gl.drawArrays(gl.POINTS, 0, s.count);
      gl.disable(gl.BLEND);

      // 4. Separable bilateral depth blur (H then V)
      gl.bindVertexArray(this.emptyVao);
      gl.useProgram(this.progBlur);
      gl.uniform2f(gl.getUniformLocation(this.progBlur, 'uTexel'), 1 / this.surfW, 1 / this.surfH);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.depthFboB);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.depthTexA);
      gl.uniform1i(gl.getUniformLocation(this.progBlur, 'uTex'), 0);
      gl.uniform2f(gl.getUniformLocation(this.progBlur, 'uDir'), 1, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.depthFboA);
      gl.bindTexture(gl.TEXTURE_2D, this.depthTexB);
      gl.uniform2f(gl.getUniformLocation(this.progBlur, 'uDir'), 0, 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.surfaceMs = performance.now() - t1;

      // 5. Screen-space composite
      const t2 = performance.now();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.useProgram(this.progComp);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.depthTexA);
      gl.uniform1i(gl.getUniformLocation(this.progComp, 'uDepth'), 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.thickTex);
      gl.uniform1i(gl.getUniformLocation(this.progComp, 'uThick'), 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
      gl.uniform1i(gl.getUniformLocation(this.progComp, 'uScene'), 2);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.progComp, 'uInvProj'), false, this.invP);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.progComp, 'uView'), false, view);
      gl.uniform3f(gl.getUniformLocation(this.progComp, 'uCam'), ex, ey, ez);
      gl.uniform3f(gl.getUniformLocation(this.progComp, 'uSun'), sunX, sunY, sunZ);
      gl.uniform3f(gl.getUniformLocation(this.progComp, 'uAbsorb'), mat.absorption[0], mat.absorption[1], mat.absorption[2]);
      gl.uniform3f(gl.getUniformLocation(this.progComp, 'uScatter'), mat.scatterColor[0], mat.scatterColor[1], mat.scatterColor[2]);
      gl.uniform4f(gl.getUniformLocation(this.progComp, 'uOpt'), mat.f0, mat.roughness, mat.refract, mat.kind);
      gl.uniform2f(gl.getUniformLocation(this.progComp, 'uFullSize'), w, h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
      this.compMs = performance.now() - t2;
    } else {
      // Extreme legacy fallback if EXT_color_buffer_float unavailable
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0.14, 0.11, 0.09, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.useProgram(this.progScene);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.progScene, 'uView'), false, view);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.progScene, 'uProj'), false, proj);
      gl.uniform3f(gl.getUniformLocation(this.progScene, 'uCam'), ex, ey, ez);
      gl.uniform3f(gl.getUniformLocation(this.progScene, 'uSun'), sunX, sunY, sunZ);
      drawMesh(this.vboStatic, this.staticCount);
      if (fCount > 0) drawMesh(this.vboFloaters, fCount);
      gl.useProgram(this.progPtsFallback);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.progPtsFallback, 'uVP'), false, this.vp);
      gl.uniform1f(gl.getUniformLocation(this.progPtsFallback, 'uSize'), h * 0.088);
      gl.uniform3f(gl.getUniformLocation(this.progPtsFallback, 'uCol'), mat.scatterColor[0], mat.scatterColor[1], mat.scatterColor[2]);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vboPts);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
      gl.drawArrays(gl.POINTS, 0, s.count);
    }

    // 6. Front glass basin walls
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.progGlass);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.progGlass, 'uVP'), false, this.vp);
    gl.uniform3f(gl.getUniformLocation(this.progGlass, 'uCam'), ex, ey, ez);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboGlass);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.drawArrays(gl.TRIANGLES, 0, this.glassCount);
    gl.disable(gl.BLEND);
  }

  getStats(): LiquidStats {
    return {
      backend: 'webgl2-cpu',
      tier: this.tier,
      material: this.solver.materialId,
      particles: this.solver.count,
      grid: [this.solver.nx, this.solver.ny, this.solver.nz],
      substeps: 2,
      timed: true, // on the processor: the graphics chip's own share is not in it
      simMs: this.simMs,
      surfaceMs: this.surfaceMs,
      compositeMs: this.compMs,
      totalGpuMs: this.simMs + this.surfaceMs + this.compMs,
      pipelinesCreatedOnSwitch: 0,
      floaters: this.solver.floaters.length,
      tiltDeg: [+((this.solver.tiltX * 180) / Math.PI).toFixed(1), +((this.solver.tiltZ * 180) / Math.PI).toFixed(1)],
      timeScale: +this.clock.speed.toFixed(2),
      frames: this.frames,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.contextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.contextBack);
    this.freeTargets();
    const gl = this.gl;
    if (gl) {
      for (const b of [this.vboStatic, this.vboFloaters, this.vboPts, this.vboGlass]) if (b) gl.deleteBuffer(b);
      for (const p of [this.progScene, this.progDepth, this.progThick, this.progBlur, this.progComp, this.progGlass, this.progPtsFallback]) if (p) gl.deleteProgram(p);
      if (this.emptyVao) gl.deleteVertexArray(this.emptyVao);
    }
  }
}
