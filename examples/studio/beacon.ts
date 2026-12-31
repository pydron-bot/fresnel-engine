import type { LocalPair } from '../../src/experimental/net/localPair';

type Point = { x: number; y: number };
function boat(x: number, y: number, angle: number) {
  return { x, y, angle, trail: [] as Point[] };
}
const beacons = [
  [360, 211],
  [154, 118],
  [570, 304],
  [512, 112],
  [224, 320],
];
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** The host scores the rendezvous. Each device only steers its own boat. */
export function beacon(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!;
  const { width: w, height: h } = canvas;
  const sea = g.createLinearGradient(0, 0, w, h);
  sea.addColorStop(0, '#16445a');
  sea.addColorStop(0.7, '#0b273f');
  sea.addColorStop(1, '#102035');
  let pair: LocalPair | undefined,
    host = true,
    me = boat(110, 294, -0.38),
    other = boat(603, 125, 2.83);
  let target: Point | undefined,
    score = 0,
    sent = 0,
    received = 0,
    last = 0,
    lastSent = 0;
  const keys = new Set<string>();
  const steer = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    target = {
      x: clamp(((e.clientX - r.left) * w) / r.width, 18, w - 18),
      y: clamp(((e.clientY - r.top) * h) / r.height, 18, h - 18),
    };
  };
  canvas.onpointerdown = (e) => {
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    steer(e);
  };
  canvas.onpointermove = (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) steer(e);
  };
  canvas.onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS'].includes(e.code))
      return;
    e.preventDefault();
    keys.add(e.code);
    target = undefined;
  };
  canvas.onkeyup = (e) => keys.delete(e.code);
  canvas.onblur = () => keys.clear();
  const axis = (a: string, b: string) => Number(keys.has('Arrow' + a) || keys.has('Key' + b));
  function move(b: typeof me, x: number, y: number) {
    const dx = x - b.x,
      dy = y - b.y;
    if (Math.hypot(dx, dy) < 0.01) return;
    b.angle = Math.atan2(dy, dx);
    const end = b.trail[b.trail.length - 1];
    if (!end || Math.hypot(end.x - x, end.y - y) > 5) {
      b.trail.push({ x: b.x, y: b.y });
      if (b.trail.length > 13) b.trail.shift();
    }
    b.x = x;
    b.y = y;
  }
  function attach(next?: LocalPair, isHost = true) {
    pair = next;
    host = isHost;
    target = undefined;
    score = received = sent = lastSent = 0;
    me = boat(110, 294, -0.38);
    other = boat(603, 125, 2.83);
    if (!host) [me, other] = [other, me];
    if (next)
      next.onMessage = (bytes) => {
        if (bytes.length !== 6 || pair !== next) return;
        const v = new DataView(bytes.buffer, bytes.byteOffset, 6);
        const x = v.getUint16(0),
          y = v.getUint16(2);
        if (x > w || y > h) return;
        move(other, x, y);
        if (!host) score = v.getUint16(4);
        received++;
      };
  }
  function circle(x: number, y: number, r: number) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
  }
  function drawBoat(b: typeof me, colour: string, label: string) {
    g.fillStyle = colour;
    for (let i = 0; i < b.trail.length; i++) {
      g.globalAlpha = (0.36 * i) / 13;
      circle(b.trail[i].x, b.trail[i].y, 2 + i * 0.42);
      g.fill();
    }
    g.globalAlpha = 1;
    g.save();
    g.translate(b.x, b.y);
    g.rotate(b.angle);
    g.shadowBlur = 20;
    g.shadowColor = colour;
    g.beginPath();
    g.moveTo(21, 0);
    g.quadraticCurveTo(4, -14, -14, -10);
    g.lineTo(-14, 10);
    g.quadraticCurveTo(4, 14, 21, 0);
    g.fill();
    g.shadowBlur = 0;
    g.fillStyle = '#102537';
    g.fillRect(-7, -6, 11, 12);
    g.fillStyle = '#ecffff';
    g.fillRect(-6, -5, 7, 10);
    g.restore();
    g.fillStyle = colour;
    g.textAlign = 'center';
    g.font = 'bold 21px system-ui';
    g.fillText(label, clamp(b.x, 47, w - 47), b.y < 55 ? b.y + 43 : b.y - 26);
  }
  const count = document.querySelector('#count')!;
  const packet = new Uint8Array(6);
  const v = new DataView(packet.buffer);
  function frame(now: number) {
    const dt = Math.min(0.06, (now - last) / 1000);
    last = now;
    const dx = target ? target.x - me.x : axis('Right', 'D') - axis('Left', 'A');
    const dy = target ? target.y - me.y : axis('Down', 'S') - axis('Up', 'W');
    const d = Math.hypot(dx, dy);
    if (d) {
      const f = target && d < dt * 255 ? 1 : (dt * 255) / d;
      move(me, clamp(me.x + dx * f, 18, w - 18), clamp(me.y + dy * f, 18, h - 18));
      if (target && f === 1) target = undefined;
    }
    const both = pair?.phase === 'playing';
    const [x, y] = beacons[score % beacons.length];
    const inside = (p: Point) => Math.hypot(p.x - x, p.y - y) < 57;
    if (both && host && received && inside(me) && inside(other)) score = (score + 1) % 65536;
    if (pair && both && now - lastSent >= 50) {
      v.setUint16(0, Math.round(me.x));
      v.setUint16(2, Math.round(me.y));
      v.setUint16(4, score);
      if (pair.send(packet)) sent++;
      lastSent = now;
    }
    const label = both ? 'Beacons · ' + score : 'Solo';
    if (count.textContent !== label) count.textContent = label;
    g.fillStyle = sea;
    g.fillRect(0, 0, w, h);
    g.lineWidth = 1;
    g.strokeStyle = '#b9ecff12';
    g.beginPath();
    for (let i = 0; i < w; i += 48) {
      g.moveTo(i, 0);
      g.lineTo(i, h);
      g.moveTo(0, i);
      g.lineTo(w, i);
    }
    g.stroke();
    g.strokeStyle = '#84b9d235';
    g.lineWidth = 2;
    for (let i = 0; i < 90; i++) {
      const sx = (i * 347 + now * 0.008) % w,
        sy = (i * 149) % h;
      g.beginPath();
      g.moveTo(sx, sy);
      g.lineTo(sx + 6 + (i % 14), sy);
      g.stroke();
    }
    g.fillStyle = '#ffeaa016';
    g.strokeStyle = '#ffdb82';
    g.lineWidth = 3;
    circle(x, y, 57);
    g.fill();
    g.stroke();
    const t = (now % 2000) / 2000;
    g.globalAlpha = 1 - t;
    circle(x, y, 57 + 32 * t);
    g.stroke();
    g.globalAlpha = 1;
    g.fillStyle = '#ffdb82';
    circle(x, y, 6);
    g.fill();
    if (target) {
      g.strokeStyle = '#e4ffff99';
      circle(target.x, target.y, 11);
      g.stroke();
    }
    if (both) drawBoat(other, host ? '#ff9d77' : '#7ff8df', 'PAL');
    drawBoat(me, host ? '#7ff8df' : '#ff9d77', 'YOU');
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return {
    attach,
    stats: () => ({
      x: me.x,
      y: me.y,
      peerX: other.x,
      peerY: other.y,
      score,
      sent,
      received,
      phase: pair?.phase ?? 'idle',
    }),
  };
}
