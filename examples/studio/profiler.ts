import { keyboardAccess } from './keyboard';
keyboardAccess();
/** Studio timeline viewer for shareable `fresnel-perf-recording-v1` traces. */
import { hitchCause } from '../../src/core/frameStats';
import {
  PERF_RECORDING_FORMAT,
  parsePerfRecording,
  summarizePerfRecording,
  type PerfRecording,
} from '../../src/webgpu/core/perfRecording';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const framesCanvas = el<HTMLCanvasElement>('frames-canvas');
const memCanvas = el<HTMLCanvasElement>('mem-canvas');
const dlCanvas = el<HTMLCanvasElement>('dl-canvas');
const inspector = el('inspector');
const metaEl = el('meta');

let current: PerfRecording | null = null;

function kb(bytes: number): string {
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function makeSampleRecording(): PerfRecording {
  const frames = Array.from({ length: 140 }, (_, i) => {
    const isCompile = i === 42 || i === 98;
    const isUpload = i === 65 || i === 66;
    const compileMs = isCompile ? (i === 42 ? 64 : 38) : 0;
    const uploadMs = isUpload ? 14 : (i % 19 === 0 ? 3.5 : 0.4);
    const mainMs = 8.2 + Math.sin(i * 0.25) * 1.8 + (i === 112 ? 32 : 0);
    const intervalMs = Math.max(16.6, mainMs + compileMs + uploadMs + (i === 112 ? 12 : 1.5));
    return {
      atMs: +(i * 18.2).toFixed(1),
      frame: i,
      intervalMs: +intervalMs.toFixed(1),
      mainMs: +mainMs.toFixed(1),
      compileMs,
      uploadMs,
      pipelines: isCompile ? 2 : 0,
      nodeBuilds: isCompile ? 1 : 0,
      textures: isUpload ? 4 : 0,
      buffers: i % 15 === 0 ? 2 : 0,
    };
  });
  const base = {
    format: PERF_RECORDING_FORMAT,
    createdAt: new Date().toISOString(),
    backend: 'WebGL 2',
    tier: 'phone',
    url: 'sample://curbside-city?tier=phone&backend=webgl',
    userAgent: 'Sample Phone Capture',
    viewport: { width: 844, height: 390, dpr: 2 },
    durationMs: 2548,
    frames,
    compiles: [
      { seq: 1, atMs: 764, frame: 42, kind: 'render' as const, label: 'fe-glb-traffic-dec@police', ms: 64.2, async: false },
      { seq: 2, atMs: 1784, frame: 98, kind: 'node' as const, label: 'curbside-island-walls', ms: 38.1, async: false },
    ],
    hitches: [
      { atMs: 838, frame: 42, intervalMs: 75.7, jsMs: 74.2, waitMs: 1.5, pipelines: 2, computePipelines: 0, programs: 1, nodeBuilds: 1, compileMs: 64.2, postRebuilds: 0, rebuildReasons: [], rebuildMs: 0, textures: 0, buffers: 0, uploadBytes: 0, uploadMs: 0, resizes: 0, marks: [], labels: ['fe-glb-traffic-dec@police'], longTaskMs: 0, earlier: { pipelines: 0, postRebuilds: 0, rebuildReasons: [], labels: [] } },
      { atMs: 2048, frame: 112, intervalMs: 53.7, jsMs: 42.1, waitMs: 11.6, pipelines: 0, computePipelines: 0, programs: 0, nodeBuilds: 0, compileMs: 0, postRebuilds: 0, rebuildReasons: [], rebuildMs: 0, textures: 0, buffers: 0, uploadBytes: 0, uploadMs: 0, resizes: 0, marks: ['traffic-burst'], labels: [], longTaskMs: 0, earlier: { pipelines: 0, postRebuilds: 0, rebuildReasons: [], labels: [] } },
    ],
    memory: Array.from({ length: 12 }, (_, k) => ({
      atMs: k * 230,
      heapUsedMB: +(68 + k * 2.1 + (k > 7 ? -5 : 0)).toFixed(1),
      heapTotalMB: 128,
      geometries: 310 + k * 3,
      textures: 42 + (k > 4 ? 4 : 0),
    })),
    downloads: [
      { name: 'curbside/coachwork.glb', startMs: 120, durationMs: 840, transferSize: 2124920, initiatorType: 'fetch' },
      { name: 'curbside/vehicles.glb', startMs: 130, durationMs: 620, transferSize: 1587160, initiatorType: 'fetch' },
      { name: 'curbside/props.glb', startMs: 145, durationMs: 480, transferSize: 1011420, initiatorType: 'fetch' },
      { name: 'sfxlab/explosion-128.ktx2', startMs: 520, durationMs: 220, transferSize: 344064, initiatorType: 'fetch' },
      { name: 'basis/basis_transcoder.wasm', startMs: 740, durationMs: 310, transferSize: 527330, initiatorType: 'fetch' },
    ],
  };
  return { ...base, summary: summarizePerfRecording(base) };
}

function renderKpis(rec: PerfRecording) {
  const s = rec.summary;
  const items: Array<[string, string]> = [
    ['Backend / Tier', `${rec.backend} · ${rec.tier}`],
    ['Frames', String(s.frameCount)],
    ['Median / p95', `${s.medianMs} / ${s.p95Ms} ms`],
    ['Max Frame', `${s.maxMs} ms`],
    ['Stalls ≥50 / ≥250', `${s.stallsOver50} / ${s.stallsOver250}`],
    ['Compiles', `${s.compileCount} (${s.totalCompileMs} ms)`],
    ['Uploads', `${s.totalUploadMs} ms`],
    ['Downloads', kb(s.totalDownloadBytes)],
    ['Peak Heap', s.peakHeapMB !== null ? `${s.peakHeapMB} MB` : 'n/a'],
  ];
  el('kpis').replaceChildren(
    ...items.map(([k, v]) => {
      const div = document.createElement('div');
      div.className = 'kpi';
      const sm = document.createElement('small');
      sm.textContent = k;
      const st = document.createElement('strong');
      st.textContent = v;
      div.append(sm, st);
      return div;
    }),
  );
}

function drawFrames(rec: PerfRecording) {
  const ctx = framesCanvas.getContext('2d')!;
  const w = framesCanvas.width;
  const h = framesCanvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#0b111a';
  ctx.fillRect(0, 0, w, h);
  const padL = 44, padR = 12, padT = 14, padB = 22;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxMs = Math.max(60, ...rec.frames.map((f) => f.intervalMs));
  const yOf = (ms: number) => padT + plotH - (ms / maxMs) * plotH;

  // Budget lines
  for (const [ms, col, lbl] of [[16.7, '#46c88a55', '16.7'], [33.3, '#f5b94266', '33.3'], [50, '#ee5c6a77', '50']] as const) {
    if (ms > maxMs) continue;
    const y = yOf(ms);
    ctx.strokeStyle = col;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
    ctx.fillStyle = '#8ea0b8';
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(lbl, 6, y + 4);
  }

  const n = Math.max(1, rec.frames.length);
  const bw = Math.max(1, plotW / n);
  rec.frames.forEach((f, i) => {
    const x = padL + i * bw;
    const barW = Math.max(1, bw - 1);
    const totalH = (f.intervalMs / maxMs) * plotH;
    let y = padT + plotH;
    // Remainder / wait bar behind parts
    ctx.fillStyle = f.intervalMs >= 50 ? '#ee5c6a55' : '#2c3d57';
    ctx.fillRect(x, y - totalH, barW, totalH);
    const segs: Array<[number, string]> = [
      [f.mainMs, '#46c88a'],
      [f.uploadMs, '#34c2cf'],
      [f.compileMs, '#a47bff'],
    ];
    for (const [val, color] of segs) {
      if (val <= 0) continue;
      const sh = (val / maxMs) * plotH;
      ctx.fillStyle = color;
      ctx.fillRect(x, y - sh, barW, Math.max(1, sh));
      y -= sh;
    }
    if (f.intervalMs >= 50) {
      ctx.fillStyle = '#ee5c6a';
      ctx.fillRect(x, padT + plotH - totalH, barW, 3);
    }
  });
}

function drawMemory(rec: PerfRecording) {
  const ctx = memCanvas.getContext('2d')!;
  const w = memCanvas.width;
  const h = memCanvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#0b111a';
  ctx.fillRect(0, 0, w, h);
  const pts = rec.memory.filter((m) => m.heapUsedMB !== null);
  if (!pts.length) {
    ctx.fillStyle = '#8ea0b8';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('JS heap telemetry unavailable on this browser.', 16, h / 2);
    return;
  }
  const maxMB = Math.max(16, ...pts.map((p) => p.heapUsedMB ?? 0)) * 1.15;
  ctx.strokeStyle = '#4aa3ff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  pts.forEach((p, i) => {
    const x = 36 + (i / Math.max(1, pts.length - 1)) * (w - 50);
    const y = h - 20 - ((p.heapUsedMB ?? 0) / maxMB) * (h - 36);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.fillStyle = '#8ea0b8';
  ctx.font = '11px system-ui, sans-serif';
  ctx.fillText(`${maxMB.toFixed(0)} MB`, 4, 14);
  const last = pts[pts.length - 1];
  ctx.fillText(`Now ${last.heapUsedMB} MB · Geo ${last.geometries ?? '—'} · Tex ${last.textures ?? '—'}`, 36, h - 5);
}

function drawDownloads(rec: PerfRecording) {
  const ctx = dlCanvas.getContext('2d')!;
  const w = dlCanvas.width;
  const h = dlCanvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#0b111a';
  ctx.fillRect(0, 0, w, h);
  const list = [...rec.downloads].sort((a, b) => a.startMs - b.startMs).slice(0, 8);
  if (!list.length) {
    ctx.fillStyle = '#8ea0b8';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('No resource downloads captured.', 16, h / 2);
    return;
  }
  const maxEnd = Math.max(100, ...list.map((d) => d.startMs + d.durationMs));
  const rowH = (h - 16) / list.length;
  ctx.font = '11px system-ui, sans-serif';
  list.forEach((d, i) => {
    const y = 8 + i * rowH;
    const x = 180 + (d.startMs / maxEnd) * (w - 196);
    const bw = Math.max(3, (d.durationMs / maxEnd) * (w - 196));
    ctx.fillStyle = '#8ea0b8';
    ctx.fillText(d.name.slice(-24), 8, y + rowH * 0.65);
    ctx.fillStyle = '#34c2cf';
    ctx.fillRect(x, y + 3, bw, Math.max(4, rowH - 6));
  });
}

function renderTables(rec: PerfRecording) {
  const stBody = el('stalls-table').querySelector('tbody')!;
  const rows: Array<{ at: number; kind: string; detail: string; ms: number; cls: string }> = [
    ...rec.compiles.map((c) => ({ at: c.atMs, kind: `compile (${c.kind})`, detail: c.label, ms: c.ms, cls: 'badge-warn' })),
    ...rec.hitches.map((h) => ({ at: h.atMs, kind: `stall (${hitchCause(h)})`, detail: h.labels[0] || h.marks[0] || h.behind || '—', ms: h.intervalMs, cls: 'badge-bad' })),
  ].sort((a, b) => b.ms - a.ms).slice(0, 12);
  stBody.replaceChildren(
    ...rows.map((r) => {
      const tr = document.createElement('tr');
      for (const [text, cls] of [[`${(r.at / 1000).toFixed(2)}s`, ''], [r.kind, r.cls], [r.detail, ''], [`${r.ms.toFixed(1)}`, r.cls]]) {
        const td = document.createElement('td');
        td.textContent = text;
        if (cls) td.className = cls;
        tr.appendChild(td);
      }
      return tr;
    }),
  );

  const dlBody = el('dl-table').querySelector('tbody')!;
  const dls = [...rec.downloads].sort((a, b) => b.durationMs - a.durationMs).slice(0, 10);
  dlBody.replaceChildren(
    ...dls.map((d) => {
      const tr = document.createElement('tr');
      for (const text of [d.name, d.initiatorType, kb(d.transferSize), d.durationMs.toFixed(1)]) {
        const td = document.createElement('td');
        td.textContent = text;
        tr.appendChild(td);
      }
      return tr;
    }),
  );
}

function show(rec: PerfRecording) {
  current = rec;
  metaEl.textContent = `${rec.backend} · ${rec.tier} · ${rec.viewport.width}×${rec.viewport.height}@${rec.viewport.dpr}x · ${(rec.durationMs / 1000).toFixed(1)}s`;
  renderKpis(rec);
  drawFrames(rec);
  drawMemory(rec);
  drawDownloads(rec);
  renderTables(rec);
}

const inspect = (e: PointerEvent) => {
  if (!current || !current.frames.length) return;
  const rect = framesCanvas.getBoundingClientRect();
  const px = ((e.clientX - rect.left) / rect.width) * framesCanvas.width;
  const padL = 44, padR = 12;
  const idx = Math.floor(((px - padL) / (framesCanvas.width - padL - padR)) * current.frames.length);
  inspectFrame(idx);
};
let activeFrame = -1;
function inspectFrame(idx: number) {
  if (!current) return;
  const f = current.frames[idx];
  if (f) activeFrame = idx;
  if (!f) return;
  inspector.textContent = `Frame #${f.frame} @ ${(f.atMs / 1000).toFixed(2)}s · total ${f.intervalMs} ms | main ${f.mainMs} ms · compile ${f.compileMs} ms (${f.pipelines}p/${f.nodeBuilds}n) · upload ${f.uploadMs} ms (${f.textures}t/${f.buffers}b)`;
}
framesCanvas.tabIndex = 0;
framesCanvas.setAttribute('aria-label', 'Frame times. Use left and right to inspect a frame.');
inspector.setAttribute('role', 'status');
framesCanvas.onkeydown = e => {
  if (!current?.frames.length || !['ArrowRight','ArrowLeft','Home','End'].includes(e.key)) return;
  e.preventDefault();
  const last = current.frames.length - 1;
  inspectFrame(e.key === 'Home' ? 0 : e.key === 'End' ? last : Math.max(0, Math.min(last,activeFrame + (e.key === 'ArrowLeft' ? -1 : 1))));
};
// A finger only taps: it sends no move.
framesCanvas.addEventListener('pointerdown', inspect);
framesCanvas.addEventListener('pointermove', inspect);

const fileInput = el<HTMLInputElement>('file-input');
el('btn-open').addEventListener('click', () => fileInput.click());
const example = () => {
  show(makeSampleRecording());
  metaEl.textContent = `Example, not a real phone · ${metaEl.textContent}`;
};
el('btn-sample').addEventListener('click', example);
fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  try {
    show(parsePerfRecording(await file.text()));
  } catch (err) {
    metaEl.textContent = `Could not open recording: ${(err as Error).message}`;
  }
});

const drop = el('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', async (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  try {
    show(parsePerfRecording(await file.text()));
  } catch (err) {
    metaEl.textContent = `Could not open recording: ${(err as Error).message}`;
  }
});

// Show a realistic sample trace immediately so the page is self-explanatory on first open.
example();
