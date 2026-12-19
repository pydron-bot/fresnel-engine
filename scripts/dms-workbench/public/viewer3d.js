/**
 * Lightweight, zero-dependency 3D orbitable articulated skeleton viewer (Canvas 2D).
 * Works smoothly at 60 fps on iPhone Safari, iPad, and desktop with zero shader compiles.
 */
const BODY_RADIUS = [
  0.095, 0.085, 0.11, 0.048, 0.095, // pelvis, spine, chest, neck, head
  0.042, 0.036, 0.042, 0.036,       // arms
  0.068, 0.052, 0.048,              // left leg
  0.068, 0.052, 0.048,              // right leg
  0.032, 0.032, 0.034, 0.034,       // hands, toes
  0.035, 0.035,                     // clavicles
];

export class SkeletonViewer3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.clip = null;
    this.frameIdx = 0;
    this.playing = true;
    this.loop = true;
    this.speed = 1;
    this.viewMode = 'side'; // 'side' | 'overlay' | 'physics' | 'ref'
    this.follow = true;
    this.showShadow = true;

    // Orbit camera state
    this.yaw = 0.68;
    this.pitch = 0.24;
    this.distance = 3.8;
    this.target = [0, 0.85, 0];

    this._lastTs = 0;
    this._acc = 0;
    this._raf = 0;
    this._dragging = false;
    this._lastX = 0;
    this._lastY = 0;
    this._pointers = new Map();
    this._pinchDist = 0;
    this.onFrame = null;

    this._bindEvents();
    this._resize();
    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(canvas.parentElement || canvas);
    this._tick = (ts) => this._loop(ts);
    this._raf = requestAnimationFrame(this._tick);
  }

  destroy() {
    cancelAnimationFrame(this._raf);
    this._ro.disconnect();
  }

  setClip(clip, autoPlay = true) {
    this.clip = clip;
    this.frameIdx = 0;
    this._acc = 0;
    this.playing = autoPlay;
    if (clip?.kind === 'bvh') this.viewMode = 'ref';
    else if (clip?.kind === 'scenario') this.viewMode = 'physics';
    else if (clip?.kind === 'walk' && (this.viewMode === 'ref' || this.viewMode === 'physics')) this.viewMode = 'side';
    this.resetCamera();
    this.onFrame?.(this.currentFrame(), 0, clip?.frames?.length ?? 0);
    this.draw();
  }

  resetCamera() {
    this.yaw = 0.68;
    this.pitch = 0.22;
    this.distance = this.viewMode === 'side' ? 4.4 : 3.5;
    this.target = [0, 0.85, 0];
    this.draw();
  }

  setFrame(idx) {
    if (!this.clip?.frames?.length) return;
    const n = this.clip.frames.length;
    this.frameIdx = Math.max(0, Math.min(n - 1, Math.floor(idx)));
    this._acc = 0;
    this.onFrame?.(this.currentFrame(), this.frameIdx, n);
    this.draw();
  }

  stepFrame(delta) {
    this.playing = false;
    this.setFrame(this.frameIdx + delta);
  }

  currentFrame() {
    if (!this.clip?.frames?.length) return null;
    return this.clip.frames[this.frameIdx] ?? this.clip.frames[0];
  }

  _resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(200, parent.clientWidth);
    const h = Math.max(200, parent.clientHeight);
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = `${w}px`;
      this.canvas.style.height = `${h}px`;
    }
    this._w = w;
    this._h = h;
    this._dpr = dpr;
    this.draw();
  }

  _bindEvents() {
    const c = this.canvas;
    c.style.touchAction = 'none';
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this._pointers.size === 1) {
        this._dragging = true;
        this._lastX = e.clientX;
        this._lastY = e.clientY;
      } else if (this._pointers.size === 2) {
        const pts = [...this._pointers.values()];
        this._pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      }
    });
    c.addEventListener('pointermove', (e) => {
      if (!this._pointers.has(e.pointerId)) return;
      this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this._pointers.size === 2) {
        const pts = [...this._pointers.values()];
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (this._pinchDist > 0) {
          this.distance = Math.max(1.5, Math.min(14, this.distance * (this._pinchDist / d)));
          this.draw();
        }
        this._pinchDist = d;
      } else if (this._dragging) {
        const dx = e.clientX - this._lastX;
        const dy = e.clientY - this._lastY;
        this._lastX = e.clientX;
        this._lastY = e.clientY;
        this.yaw -= dx * 0.008;
        this.pitch = Math.max(-0.25, Math.min(1.25, this.pitch + dy * 0.008));
        this.draw();
      }
    });
    const endPtr = (e) => {
      this._pointers.delete(e.pointerId);
      if (this._pointers.size < 2) this._pinchDist = 0;
      if (this._pointers.size === 0) this._dragging = false;
    };
    c.addEventListener('pointerup', endPtr);
    c.addEventListener('pointercancel', endPtr);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.distance = Math.max(1.5, Math.min(14, this.distance * Math.exp(e.deltaY * 0.0012)));
      this.draw();
    }, { passive: false });
    c.addEventListener('dblclick', () => this.resetCamera());
  }

  _loop(ts) {
    if (!this._lastTs) this._lastTs = ts;
    const rawDt = Math.min(0.1, (ts - this._lastTs) / 1000);
    this._lastTs = ts;

    if (this.clip?.frames?.length > 1 && this.playing) {
      const fdt = this.clip.dt || 1 / 30;
      this._acc += rawDt * this.speed;
      if (this._acc >= fdt) {
        const step = Math.floor(this._acc / fdt);
        this._acc -= step * fdt;
        let next = this.frameIdx + step;
        if (next >= this.clip.frames.length) {
          if (this.loop) next = next % this.clip.frames.length;
          else {
            next = this.clip.frames.length - 1;
            this.playing = false;
          }
        }
        this.frameIdx = next;
        this.onFrame?.(this.currentFrame(), this.frameIdx, this.clip.frames.length);
      }
    }
    this.draw();
    this._raf = requestAnimationFrame(this._tick);
  }

  _buildCamera() {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const camX = this.target[0] + this.distance * cp * sy;
    const camY = this.target[1] + this.distance * sp;
    const camZ = this.target[2] + this.distance * cp * cy;

    // Forward vector (target - cam)
    let fx = this.target[0] - camX;
    let fy = this.target[1] - camY;
    let fz = this.target[2] - camZ;
    const fl = Math.hypot(fx, fy, fz) || 1;
    fx /= fl; fy /= fl; fz /= fl;

    // Right = forward x worldUp(0,1,0)
    let rx = -fz, ry = 0, rz = fx;
    const rl = Math.hypot(rx, rz) || 1;
    rx /= rl; rz /= rl;

    // Up = right x forward
    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;

    const fov = Math.min(this._w, this._h) * 0.92;
    return (x, y, z) => {
      const dx = x - camX;
      const dy = y - camY;
      const dz = z - camZ;
      const cz = dx * fx + dy * fy + dz * fz;
      if (cz <= 0.1) return null;
      const cx = dx * rx + dy * ry + dz * rz;
      const cyy = dx * ux + dy * uy + dz * uz;
      return {
        x: this._w * 0.5 + (cx / cz) * fov,
        y: this._h * 0.52 - (cyy / cz) * fov,
        z: cz,
        s: fov / cz,
      };
    };
  }

  draw() {
    const ctx = this.ctx;
    if (!ctx || !this._w) return;
    ctx.save();
    ctx.scale(this._dpr, this._dpr);

    // Background gradient
    const bg = ctx.createLinearGradient(0, 0, 0, this._h);
    bg.addColorStop(0, '#0c1420');
    bg.addColorStop(0.62, '#131d2d');
    bg.addColorStop(1, '#0b1018');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this._w, this._h);

    const frame = this.currentFrame();
    if (frame && this.follow) {
      const src = frame.bodies || frame.ref;
      if (src) {
        const px = src[0], py = src[1], pz = src[2];
        this.target[0] += (px - this.target[0]) * 0.18;
        this.target[1] += (Math.max(0.5, py * 0.85) - this.target[1]) * 0.18;
        this.target[2] += (pz - this.target[2]) * 0.18;
      }
    }

    const project = this._buildCamera();

    // Ground grid centered around camera target
    const gx0 = Math.floor(this.target[0]) - 6;
    const gz0 = Math.floor(this.target[2]) - 6;
    ctx.lineWidth = 1;
    for (let i = 0; i <= 12; i++) {
      const x = gx0 + i;
      const p1 = project(x, 0, gz0);
      const p2 = project(x, 0, gz0 + 12);
      if (p1 && p2) {
        ctx.strokeStyle = x === 0 ? 'rgba(95,165,255,0.28)' : 'rgba(148,175,210,0.09)';
        ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
      }
      const z = gz0 + i;
      const p3 = project(gx0, 0, z);
      const p4 = project(gx0 + 12, 0, z);
      if (p3 && p4) {
        ctx.strokeStyle = z === 0 ? 'rgba(95,165,255,0.28)' : 'rgba(148,175,210,0.09)';
        ctx.beginPath(); ctx.moveTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y); ctx.stroke();
      }
    }

    // Forward direction arrow (+Z) on floor
    const a0 = project(0, 0.005, 0), a1 = project(0, 0.005, 1.0);
    if (a0 && a1) {
      ctx.strokeStyle = 'rgba(102, 217, 154, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(a0.x, a0.y); ctx.lineTo(a1.x, a1.y); ctx.stroke();
    }

    // Optional scenario boxes
    if (this.clip?.boxes?.length) {
      for (const box of this.clip.boxes) this._drawBox(ctx, project, box);
    }

    if (!frame || !this.clip) {
      ctx.fillStyle = 'rgba(170,190,215,0.65)';
      ctx.font = '14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Select or record a clip to watch it here', this._w * 0.5, this._h * 0.5);
      ctx.restore();
      return;
    }

    const joints = this.clip.joints || [];
    const hasPhys = !!frame.bodies;
    const hasRef = !!frame.ref;
    const mode = this.viewMode;

    const physOffset = mode === 'side' && hasPhys && hasRef ? 0.65 : 0;
    const refOffset = mode === 'side' && hasPhys && hasRef ? -0.65 : 0;

    // Ground foot contact dots & CoM marker
    if (hasPhys && (mode === 'side' || mode === 'overlay' || mode === 'physics')) {
      if (frame.lFoot) this._drawGroundDot(ctx, project, frame.bodies[11 * 3] + physOffset, frame.bodies[11 * 3 + 2], 0.075, '#4ade80');
      if (frame.rFoot) this._drawGroundDot(ctx, project, frame.bodies[14 * 3] + physOffset, frame.bodies[14 * 3 + 2], 0.075, '#4ade80');
      if (frame.com) this._drawGroundDot(ctx, project, frame.com[0] + physOffset, frame.com[1], 0.045, '#f59e0b');
    }

    const primitives = [];

    if (hasRef && (mode === 'side' || mode === 'overlay' || mode === 'ref')) {
      const alpha = mode === 'overlay' ? 0.48 : 0.92;
      this._collectSkeleton(primitives, project, frame.ref, joints, refOffset, '#60a5fa', '#93c5fd', alpha, mode === 'overlay');
    }
    if (hasPhys && (mode === 'side' || mode === 'overlay' || mode === 'physics')) {
      const fell = !!frame.fell;
      const limbCol = fell ? '#f87171' : '#f5b942';
      const headCol = fell ? '#fca5a5' : '#fde68a';
      this._collectSkeleton(primitives, project, frame.bodies, joints, physOffset, limbCol, headCol, 1.0, false);
    }

    // Shadows first
    if (this.showShadow) {
      if (hasRef && (mode === 'side' || mode === 'ref')) this._drawShadow(ctx, project, frame.ref, joints, refOffset);
      if (hasPhys && (mode === 'side' || mode === 'overlay' || mode === 'physics')) this._drawShadow(ctx, project, frame.bodies, joints, physOffset);
    }

    // Depth-sorted back-to-front draw
    primitives.sort((a, b) => b.z - a.z);
    for (const p of primitives) {
      ctx.globalAlpha = p.alpha;
      if (p.type === 'seg') {
        ctx.strokeStyle = p.color;
        ctx.lineCap = 'round';
        ctx.lineWidth = p.w;
        ctx.beginPath();
        ctx.moveTo(p.x1, p.y1);
        ctx.lineTo(p.x2, p.y2);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        if (p.stroke) {
          ctx.strokeStyle = p.stroke;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1;

    // Legend pills
    ctx.font = '600 11px ui-monospace, monospace';
    ctx.textAlign = 'left';
    let lx = 12;
    if (hasRef && (mode === 'side' || mode === 'overlay' || mode === 'ref')) {
      ctx.fillStyle = '#93c5fd';
      ctx.fillText('● BVH ref', lx, 20);
      lx += 82;
    }
    if (hasPhys && (mode === 'side' || mode === 'overlay' || mode === 'physics')) {
      ctx.fillStyle = frame.fell ? '#f87171' : '#fcd34d';
      ctx.fillText(frame.fell ? '● Physics (fell)' : '● Physics', lx, 20);
    }

    ctx.restore();
  }

  _collectSkeleton(out, project, bodies, joints, xOff, limbCol, jointCol, alpha, wireOnly) {
    const pts = [];
    for (let i = 0; i < 21; i++) {
      pts.push(project(bodies[i * 3] + xOff, bodies[i * 3 + 1], bodies[i * 3 + 2]));
    }
    for (const [a, b] of joints) {
      const pa = pts[a], pb = pts[b];
      if (!pa || !pb) continue;
      const rad = ((BODY_RADIUS[a] || 0.04) + (BODY_RADIUS[b] || 0.04)) * 0.45;
      const w = Math.max(wireOnly ? 2 : 3, Math.min(34, rad * 2 * ((pa.s + pb.s) * 0.5)));
      out.push({ type: 'seg', x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y, z: (pa.z + pb.z) * 0.5, w, color: limbCol, alpha });
    }
    for (let i = 0; i < 21; i++) {
      const p = pts[i];
      if (!p) continue;
      const baseR = i === 4 ? 0.105 : i === 0 ? 0.08 : (BODY_RADIUS[i] || 0.03) * 0.72;
      const r = Math.max(2, Math.min(28, baseR * p.s));
      out.push({
        type: 'dot',
        x: p.x,
        y: p.y,
        z: p.z - (i === 4 ? 0.01 : 0),
        r,
        color: i === 4 ? jointCol : wireOnly ? limbCol : '#1e293b',
        stroke: wireOnly ? null : jointCol,
        alpha,
      });
    }
  }

  _drawShadow(ctx, project, bodies, joints, xOff) {
    ctx.strokeStyle = 'rgba(0,0,0,0.34)';
    ctx.lineCap = 'round';
    ctx.lineWidth = 7;
    ctx.beginPath();
    for (const [a, b] of joints) {
      const pa = project(bodies[a * 3] + xOff, 0.002, bodies[a * 3 + 2]);
      const pb = project(bodies[b * 3] + xOff, 0.002, bodies[b * 3 + 2]);
      if (!pa || !pb) continue;
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
    }
    ctx.stroke();
  }

  _drawGroundDot(ctx, project, x, z, rWorld, color) {
    const p = project(x, 0.004, z);
    if (!p) return;
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.78;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, Math.max(3, rWorld * p.s), Math.max(1.8, rWorld * p.s * 0.42), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  _drawBox(ctx, project, box) {
    const hx = box.sx * 0.5, hy = box.sy * 0.5, hz = box.sz * 0.5;
    const c = [
      [box.cx - hx, box.cy - hy, box.cz - hz],
      [box.cx + hx, box.cy - hy, box.cz - hz],
      [box.cx + hx, box.cy - hy, box.cz + hz],
      [box.cx - hx, box.cy - hy, box.cz + hz],
      [box.cx - hx, box.cy + hy, box.cz - hz],
      [box.cx + hx, box.cy + hy, box.cz - hz],
      [box.cx + hx, box.cy + hy, box.cz + hz],
      [box.cx - hx, box.cy + hy, box.cz + hz],
    ].map(([x, y, z]) => project(x, y, z));
    const edges = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
    ctx.strokeStyle = 'rgba(148,185,230,0.45)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (const [a, b] of edges) {
      if (!c[a] || !c[b]) continue;
      ctx.moveTo(c[a].x, c[a].y);
      ctx.lineTo(c[b].x, c[b].y);
    }
    ctx.stroke();
  }
}
