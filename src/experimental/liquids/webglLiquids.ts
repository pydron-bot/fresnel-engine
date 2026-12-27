/**
 * Fresnel Engine — Honest WebGL 2 CPU Liquids Fallback (`src/experimental/liquids/webglLiquids.ts`).
 *
 * Uses the exact same `CpuLiquidSolver` (`2,000–3,400` particles calculated on CPU) and
 * renders the wooden studio table, basin frame, dynamic floaters, soft-shaded liquid splats,
 * and glass walls via WebGL 2 (with `webglcontextlost` recovery & clean `dispose()`).
 */
import { buildFloatersVertices, buildGlassWallsMesh, buildStaticStudioMesh } from './geometry';
import { CpuLiquidSolver } from './cpuSolver';
import {
  BASIN_DIMS,
  LIQUID_MATERIALS,
  LIQUID_TIER_BUDGETS,
  type FloaterKind,
  type LiquidMaterialId,
  type LiquidStats,
  type LiquidTier,
} from './types';

function perspective(fovy: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovy * 0.5), nf = 1 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / aspect; m[5] = f; m[10] = (far + near) * nf; m[11] = -1; m[14] = 2 * far * near * nf;
  return m;
}
function lookAt(eye: [number, number, number], t: [number, number, number]): Float32Array {
  let zx = eye[0] - t[0], zy = eye[1] - t[1], zz = eye[2] - t[2];
  let zl = Math.hypot(zx, zy, zz) || 1; zx /= zl; zy /= zl; zz /= zl;
  let xx = zz, xy = 0, xz = -zx;
  let xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xz /= xl;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  const m = new Float32Array(16);
  m[0] = xx; m[1] = yx; m[2] = zx; m[4] = xy; m[5] = yy; m[6] = zy; m[8] = xz; m[9] = yz; m[10] = zz;
  m[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  m[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  m[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  m[15] = 1;
  return m;
}
function mul(a: Float32Array, b: Float32Array, out: Float32Array): void {
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
}

export class WebGlLiquids {
  readonly tier: LiquidTier;
  readonly solver: CpuLiquidSolver;
  private gl!: WebGL2RenderingContext;
  private canvas: HTMLCanvasElement;
  private progMesh!: WebGLProgram;
  private progPts!: WebGLProgram;
  private progGlass!: WebGLProgram;
  private vboStatic!: WebGLBuffer;
  private staticCount = 0;
  private vboFloaters!: WebGLBuffer;
  private vboPts!: WebGLBuffer;
  private vboGlass!: WebGLBuffer;
  private glassCount = 0;
  private readonly ptsData: Float32Array;
  private readonly flScratch: number[] = [];
  private readonly flUpload = new Float32Array(260_000);
  private readonly vp = new Float32Array(16);
  private disposed = false;

  camYaw = 0.34;
  camPitch = 0.36;
  camDist = 2.65;
  private simMs = 0;

  constructor(canvas: HTMLCanvasElement, tier: LiquidTier) {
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
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); });
    this.canvas.addEventListener('webglcontextrestored', () => { if (!this.disposed) this.build(); });
    this.build();
  }

  private compile(vsSrc: string, fsSrc: string): WebGLProgram {
    const gl = this.gl;
    const s = (t: number, src: string) => {
      const sh = gl.createShader(t)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, s(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, s(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    return p;
  }

  private build(): void {
    const gl = this.gl;
    this.progMesh = this.compile(
      `#version 300 es
       layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec3 aCol; layout(location=3) in vec3 aKind;
       uniform mat4 uVP; out vec3 vN; out vec3 vC; out vec3 vP; out float vK;
       void main(){ vP=aPos; vN=normalize(aNrm); vC=aCol; vK=aKind.z; gl_Position=uVP*vec4(aPos,1.0); }`,
      `#version 300 es
       precision highp float; in vec3 vN; in vec3 vC; in vec3 vP; in float vK; out vec4 o;
       void main(){
         if(vK>2.5){ o=vec4(mix(vec3(0.95,0.86,0.72),vec3(0.55,0.70,0.88),clamp(vP.y*0.08+0.4,0.0,1.0)),1.0); return; }
         vec3 c=vC; if(vK<0.5){ float g=0.88+0.12*sin(vP.z*22.0)*cos(vP.x*4.0); c*=g; }
         float ndl=max(dot(normalize(vN),normalize(vec3(0.55,0.72,0.42))),0.0);
         o=vec4(pow(max(c*(0.36+0.78*ndl),vec3(0.0)),vec3(1.0/2.2)),1.0);
       }`,
    );
    this.progPts = this.compile(
      `#version 300 es
       layout(location=0) in vec4 aPosFoam; uniform mat4 uVP; uniform float uSize; out float vFoam;
       void main(){ vFoam=aPosFoam.w; vec4 clip=uVP*vec4(aPosFoam.xyz,1.0); gl_PointSize=clamp(uSize/max(0.4,clip.w),6.0,46.0); gl_Position=clip; }`,
      `#version 300 es
       precision highp float; in float vFoam; uniform vec3 uCol; uniform float uMatK; out vec4 o;
       void main(){
         vec2 q=gl_PointCoord*2.0-1.0; float d2=dot(q,q); if(d2>1.0) discard;
         vec3 n=normalize(vec3(q.x,-q.y,sqrt(max(0.0,1.0-d2))));
         float ndl=max(dot(n,normalize(vec3(0.5,0.7,0.5))),0.0);
         float spec=uMatK>2.5?0.0:pow(max(dot(n,normalize(vec3(0.3,0.5,0.85))),0.001),48.0)*0.85;
         vec3 base=mix(uCol*(0.42+0.68*ndl),vec3(0.95,0.97,1.0),clamp(vFoam*0.8,0.0,0.8));
         float a=uMatK>2.5?1.0:0.86;
         o=vec4(pow(max(base+vec3(spec),vec3(0.0)),vec3(1.0/2.2)),a);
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
         o=vec4(mix(vec3(0.76,0.90,0.94),vec3(0.95,0.99,1.0),rim),clamp(fres*0.25+rim*0.45,0.04,0.68));
       }`,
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

  resize(w: number, h: number): void {
    this.canvas.width = Math.max(2, Math.round(w));
    this.canvas.height = Math.max(2, Math.round(h));
  }

  setMaterial(id: LiquidMaterialId): void {
    this.solver.materialId = id;
    this.solver.reset(id === 'sand' ? 'cone' : id === 'snow' ? 'block' : 'dam');
  }
  dropFloater(kind: FloaterKind): void { this.solver.dropFloater(kind, 0.2, 0.86, 0); }
  addWave(): void { this.solver.addWave(1.65); }
  resetParticles(): void { this.solver.reset(this.solver.materialId === 'sand' ? 'cone' : this.solver.materialId === 'snow' ? 'block' : 'dam'); }

  stepAndRender(): void {
    if (this.disposed || !this.gl) return;
    const t0 = performance.now();
    this.solver.step(0.005);
    this.solver.step(0.005);
    this.simMs = +(performance.now() - t0).toFixed(2);

    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.22, 0.18, 0.14, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);

    const tgt: [number, number, number] = [0, 0.34, 0];
    const ex = tgt[0] + Math.sin(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
    const ey = tgt[1] + Math.sin(this.camPitch) * this.camDist;
    const ez = tgt[2] + Math.cos(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
    mul(perspective((42 * Math.PI) / 180, this.canvas.width / this.canvas.height, 0.1, 40), lookAt([ex, ey, ez], tgt), this.vp);

    const drawMesh = (buf: WebGLBuffer, count: number) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 48, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 48, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 48, 24);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 48, 36);
      gl.drawArrays(gl.TRIANGLES, 0, count);
    };

    gl.useProgram(this.progMesh);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.progMesh, 'uVP'), false, this.vp);
    drawMesh(this.vboStatic, this.staticCount);

    const fCount = buildFloatersVertices(this.solver.floaters, this.flScratch);
    if (fCount > 0) {
      for (let i = 0; i < this.flScratch.length; i++) this.flUpload[i] = this.flScratch[i];
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vboFloaters);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.flUpload.subarray(0, this.flScratch.length));
      drawMesh(this.vboFloaters, fCount);
    }

    const s = this.solver;
    for (let i = 0; i < s.count; i++) {
      this.ptsData[i * 4] = s.px[i];
      this.ptsData[i * 4 + 1] = s.py[i];
      this.ptsData[i * 4 + 2] = s.pz[i];
      this.ptsData[i * 4 + 3] = s.foam[i];
    }
    const mat = LIQUID_MATERIALS[s.materialId];
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.progPts);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.progPts, 'uVP'), false, this.vp);
    gl.uniform1f(gl.getUniformLocation(this.progPts, 'uSize'), this.canvas.height * 0.088);
    gl.uniform3f(gl.getUniformLocation(this.progPts, 'uCol'), mat.scatterColor[0], mat.scatterColor[1], mat.scatterColor[2]);
    gl.uniform1f(gl.getUniformLocation(this.progPts, 'uMatK'), mat.kind);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboPts);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.ptsData);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
    gl.drawArrays(gl.POINTS, 0, s.count);

    gl.depthMask(false);
    gl.useProgram(this.progGlass);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.progGlass, 'uVP'), false, this.vp);
    gl.uniform3f(gl.getUniformLocation(this.progGlass, 'uCam'), ex, ey, ez);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vboGlass);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.drawArrays(gl.TRIANGLES, 0, this.glassCount);
    gl.depthMask(true);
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
      simMs: this.simMs,
      surfaceMs: 0,
      compositeMs: 0,
      totalGpuMs: this.simMs,
      pipelinesCreatedOnSwitch: 0,
      floaters: this.solver.floaters.length,
      tiltDeg: [+((this.solver.tiltX * 180) / Math.PI).toFixed(1), +((this.solver.tiltZ * 180) / Math.PI).toFixed(1)],
      timeScale: 1,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    if (gl) {
      gl.deleteBuffer(this.vboStatic);
      gl.deleteBuffer(this.vboFloaters);
      gl.deleteBuffer(this.vboPts);
      gl.deleteBuffer(this.vboGlass);
      gl.deleteProgram(this.progMesh);
      gl.deleteProgram(this.progPts);
      gl.deleteProgram(this.progGlass);
    }
  }
}
