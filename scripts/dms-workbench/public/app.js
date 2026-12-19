import { SkeletonViewer3D } from '/viewer3d.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toast(msg, ms = 2800) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._tm);
  toast._tm = setTimeout(() => t.classList.remove('show'), ms);
}

async function api(url, opts = {}) {
  const res = await fetch(url, opts);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; }
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
  return data;
}

const viewer = new SkeletonViewer3D($('viewer-canvas'));
let state = {
  bvhClips: [],
  selectedBvh: null,
  tunables: [],
  tuneGroups: [],
  activeTuneGroup: 'balance',
  tuneOverrides: {},
  tunePresets: [],
  activeJob: null,
  runs: [],
};

// ---------------------------------------------------------------- Tabs
function switchTab(name) {
  for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('active', b.dataset.tab === name);
  for (const s of document.querySelectorAll('section.tab')) s.classList.toggle('active', s.id === `tab-${name}`);
  if (name === 'clips') viewer._resize();
}
document.querySelectorAll('#tabs button').forEach((b) => {
  b.addEventListener('click', () => switchTab(b.dataset.tab));
});

// ---------------------------------------------------------------- Viewer & Clips
viewer.onFrame = (frame, idx, total) => {
  const scrub = $('scrubber');
  scrub.max = String(Math.max(0, total - 1));
  scrub.value = String(idx);
  $('btn-play').textContent = viewer.playing ? 'Pause' : 'Play';
  if (!frame) {
    $('frame-readout').textContent = '0.00 s';
    return;
  }
  $('frame-readout').textContent = `${Number(frame.t).toFixed(2)} s`;
  const s = [];
  if (frame.phase !== undefined) s.push(['Phase', `${(frame.phase * 100).toFixed(0)}%`, '']);
  if (frame.pelY !== undefined) s.push(['Pelvis Y', `${frame.pelY.toFixed(2)} m`, frame.pelY < 0.58 ? 'bad' : '']);
  if (frame.dist !== undefined) s.push(['Dist', `${frame.dist.toFixed(2)} m`, 'good']);
  if (frame.speed !== undefined) s.push(['Speed', `${frame.speed.toFixed(2)} m/s`, '']);
  if (frame.rmsDeg !== undefined) s.push(['Pose RMS', `${frame.rmsDeg}°`, frame.rmsDeg > 25 ? 'warn' : '']);
  if (frame.assist !== undefined) s.push(['Assist', `${frame.assist.toFixed(2)} J`, frame.assist === 0 ? 'good' : 'warn']);
  if (frame.lFoot !== undefined) s.push(['Feet', `${frame.lFoot ? 'L' : '·'} / ${frame.rFoot ? 'R' : '·'}`, '']);
  if (frame.state) s.push(['State', frame.state, frame.fell ? 'bad' : '']);
  $('clip-stats').innerHTML = s.map(([k, v, cls]) => `<div class="stat"><div class="k">${esc(k)}</div><div class="v ${cls}">${esc(v)}</div></div>`).join('');
};

function showClip(clip) {
  viewer.setClip(clip, true);
  $('view-mode').value = viewer.viewMode;
  $('clip-title').textContent = clip.label || 'Clip';
  const sum = clip.summary || {};
  const lines = [];
  if (clip.kind === 'walk') {
    lines.push(`Survived ${sum.survivedSec} s · Dist ${sum.distanceM} m · Mean ${sum.meanSpeedMps} / target ${sum.targetSpeedMps} m/s · RMS ${sum.meanPoseRmsDeg}° · Assist ${sum.assistWork} J`);
    if (sum.fell) lines.push(`Fell at ${sum.fellAt} s (${sum.fellReason})`);
  } else if (clip.kind === 'scenario') {
    lines.push(`${sum.scenarioId} seed ${sum.seed} · ${sum.passed ? 'PASS' : 'FAIL'} · max ICP ${sum.maxIcp} m · Assist ${sum.assistWork} J`);
    if (sum.failure) lines.push(`Failure: ${sum.failure}`);
    if (sum.events?.length) lines.push(sum.events.slice(-4).join('\n'));
  } else if (clip.kind === 'bvh') {
    lines.push(`Duration ${sum.duration} s · Speed ${sum.speedMps} m/s · Loop RMS ${sum.loopRmsDeg}° · Missing: ${sum.missing?.length ? sum.missing.join(', ') : 'none'}`);
  }
  $('clip-events').textContent = lines.join('\n');
  switchTab('clips');
}

$('btn-play').onclick = () => {
  viewer.playing = !viewer.playing;
  $('btn-play').textContent = viewer.playing ? 'Pause' : 'Play';
};
$('btn-prev').onclick = () => viewer.stepFrame(-1);
$('btn-next').onclick = () => viewer.stepFrame(1);
$('scrubber').oninput = (e) => { viewer.playing = false; viewer.setFrame(Number(e.target.value)); };
$('play-speed').onchange = (e) => { viewer.speed = Number(e.target.value); };
$('view-mode').onchange = (e) => { viewer.viewMode = e.target.value; viewer.draw(); };
$('btn-cam-reset').onclick = () => viewer.resetCamera();

async function recordWalk(zeroResidual, label) {
  try {
    toast('Recording clip...');
    const clip = await api('/api/clips/record-walk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ zeroResidual, maxSec: 6, label, save: true }),
    });
    showClip(clip);
    loadSavedClips();
  } catch (e) { toast(e.message, 4000); }
}
$('btn-rec-driver').onclick = async () => {
  try {
    const val = $('drv-bvh').value || 'bundled:cmu-02_01-walk.bvh';
    const sep = val.indexOf(':');
    const bvhSource = sep > 0 ? val.slice(0, sep) : 'bundled';
    const bvhName = sep > 0 ? val.slice(sep + 1) : val;
    const impact = $('drv-impact').value;
    const dur = Math.max(Number($('drv-dur').value || 10), impact === 'knockdown' || impact === 'shot' ? 13 : 4);
    toast(`Simulating ${bvhName} (${impact})...`);
    const clip = await api('/api/clips/record-driver', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bvhSource, bvhName, impact, duration: dur,
        pinWeight: Number($('drv-pin').value || 0.85),
        injury: Number($('drv-inj').value || 0),
        fatigue: Number($('drv-fat').value || 0),
        save: true,
      }),
    });
    showClip(clip);
    loadSavedClips();
  } catch (e) { toast(e.message, 4500); }
};
$('btn-rec-default-walk').onclick = () => recordWalk(false, 'Default Neural Walk v2 vs CMU 02_01');
$('btn-rec-pure-bvh').onclick = () => recordWalk(true, 'Pure BVH Baseline (no NN)');

$('btn-rec-scenario').onclick = async () => {
  try {
    const scenarioId = $('rec-scenario').value;
    const seed = Number($('rec-seed').value || 1);
    const tune = $('rec-use-tune').checked ? state.tuneOverrides : null;
    toast(`Recording ${scenarioId} (seed ${seed})...`);
    const clip = await api('/api/clips/record-scenario', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenarioId, seed, tune, save: true }),
    });
    showClip(clip);
    loadSavedClips();
  } catch (e) { toast(e.message, 4000); }
};

async function loadSavedClips() {
  const { clips } = await api('/api/clips/saved');
  const box = $('saved-clips-list');
  if (!clips.length) {
    box.innerHTML = '<div class="muted">No saved clips yet. Tap "Default Neural Walk" or finish a training run!</div>';
    return;
  }
  box.innerHTML = clips.map((c) => `
    <div class="item">
      <div class="item-head">
        <span class="item-title">${esc(c.label)}</span>
        <span class="badge ${c.kind === 'walk' ? 'blue' : c.summary?.passed === false ? 'bad' : 'good'}">${esc(c.kind)}</span>
      </div>
      <div class="muted mono">${c.duration} s · ${c.frameCount} frames${c.summary?.distanceM !== undefined ? ` · ${c.summary.distanceM} m` : ''}</div>
      <div class="row" style="margin:2px 0 0">
        <button class="btn sm primary" data-play-saved="${esc(c.id)}">Watch</button>
        <button class="btn sm danger" data-del-saved="${esc(c.id)}">Delete</button>
      </div>
    </div>
  `).join('');
  box.querySelectorAll('[data-play-saved]').forEach((b) => {
    b.onclick = async () => {
      const clip = await api(`/api/clips/saved/${encodeURIComponent(b.dataset.playSaved)}`);
      showClip(clip);
    };
  });
  box.querySelectorAll('[data-del-saved]').forEach((b) => {
    b.onclick = async () => {
      await api(`/api/clips/saved/${encodeURIComponent(b.dataset.delSaved)}`, { method: 'DELETE' });
      loadSavedClips();
    };
  });
}
$('btn-refresh-clips').onclick = loadSavedClips;

// ---------------------------------------------------------------- BVH Library & Upload
function renderBvhMetrics(info) {
  const win = info.window || info.suggested;
  if (!win) { $('bvh-metrics').innerHTML = ''; return; }
  const rows = [
    ['Duration', `${info.duration} s`, ''],
    ['Frames', `${info.frames} (${info.fps} fps)`, ''],
    ['Speed', `${win.speedMps} m/s`, win.speedMps > 0.3 ? 'good' : ''],
    ['Loop RMS', `${win.loopRmsDeg}°`, win.loopRmsDeg < 12 ? 'good' : win.loopRmsDeg < 25 ? 'warn' : 'bad'],
    ['Missing', `${info.missing?.length ?? 0}`, info.missing?.length ? 'bad' : 'good'],
    ['Yaw', `${win.travelYawDeg}°`, ''],
  ];
  $('bvh-metrics').innerHTML = rows.map(([k, v, cls]) => `<div class="stat"><div class="k">${esc(k)}</div><div class="v ${cls}">${esc(v)}</div></div>`).join('');
}

function selectBvh(clip) {
  state.selectedBvh = clip;
  $('bvh-sel-label').textContent = `${clip.name} (${clip.source})`;
  const win = clip.suggested || clip.window;
  if (win) {
    $('bvh-start').value = win.startSec;
    $('bvh-end').value = win.endSec;
  }
  renderBvhMetrics(clip);
  renderBvhList();
}

function renderBvhList() {
  const box = $('bvh-list');
  const sel = $('job-bvh');
  const prevSel = sel.value;
  const optsHtml = state.bvhClips.map((c) => {
    const val = `${c.source}:${c.name}`;
    return `<option value="${esc(val)}">${c.source === 'uploaded' ? '★ ' : ''}${esc(c.name)} (${c.duration}s)</option>`;
  }).join('');
  sel.innerHTML = optsHtml;
  if (prevSel && [...sel.options].some((o) => o.value === prevSel)) sel.value = prevSel;
  const drvSel = $('drv-bvh');
  if (drvSel) {
    const prevDrv = drvSel.value;
    drvSel.innerHTML = optsHtml;
    if (prevDrv && [...drvSel.options].some((o) => o.value === prevDrv)) drvSel.value = prevDrv;
    else if ([...drvSel.options].some((o) => o.value === 'bundled:cmu-02_01-walk.bvh')) drvSel.value = 'bundled:cmu-02_01-walk.bvh';
  }

  box.innerHTML = state.bvhClips.map((c) => {
    const selected = state.selectedBvh && state.selectedBvh.name === c.name && state.selectedBvh.source === c.source;
    const missBadge = c.missing?.length ? `<span class="badge bad">${c.missing.length} missing</span>` : `<span class="badge good">21/21 ok</span>`;
    return `
      <div class="item ${selected ? 'selected' : ''}">
        <div class="item-head">
          <span class="item-title">${esc(c.name)}</span>
          <span class="row" style="margin:0;gap:4px">
            ${c.source === 'uploaded' ? '<span class="badge blue">uploaded</span>' : '<span class="badge">CMU/ref</span>'}
            ${missBadge}
          </span>
        </div>
        <div class="muted mono">${c.duration} s · ${c.frames}f @ ${c.fps}fps · stride ${c.suggested?.startSec ?? 0}–${c.suggested?.endSec ?? c.duration}s (${c.suggested?.speedMps ?? 0} m/s)</div>
        <div class="row" style="margin:2px 0 0">
          <button class="btn sm" data-sel-bvh="${esc(c.source + ':' + c.name)}">Inspect</button>
          <button class="btn sm primary" data-prev-bvh="${esc(c.source + ':' + c.name)}">Preview 3D</button>
          ${c.source === 'uploaded' ? `<button class="btn sm danger" data-del-bvh="${esc(c.name)}">Delete</button>` : ''}
        </div>
      </div>
    `;
  }).join('');

  const findClip = (val) => {
    const idx = val.indexOf(':');
    return state.bvhClips.find((c) => c.source === val.slice(0, idx) && c.name === val.slice(idx + 1));
  };
  box.querySelectorAll('[data-sel-bvh]').forEach((b) => {
    b.onclick = () => selectBvh(findClip(b.dataset.selBvh));
  });
  box.querySelectorAll('[data-prev-bvh]').forEach((b) => {
    b.onclick = async () => {
      const c = findClip(b.dataset.prevBvh);
      if (!c) return;
      selectBvh(c);
      try {
        toast(`Loading preview of ${c.name}...`);
        const clip = await api(`/api/bvh/${c.source}/${encodeURIComponent(c.name)}/preview?startSec=0&endSec=${c.duration}`);
        showClip(clip);
      } catch (e) { toast(e.message, 4000); }
    };
  });
  box.querySelectorAll('[data-del-bvh]').forEach((b) => {
    b.onclick = async () => {
      await api(`/api/bvh/uploaded/${encodeURIComponent(b.dataset.delBvh)}`, { method: 'DELETE' });
      toast(`Deleted ${b.dataset.delBvh}`);
      loadBvhClips();
    };
  });
}

async function loadBvhClips() {
  const { clips } = await api('/api/bvh');
  state.bvhClips = clips;
  if (!state.selectedBvh && clips.length) {
    state.selectedBvh = clips.find((c) => c.name === 'cmu-02_01-walk.bvh') || clips[0];
  }
  renderBvhList();
  if (state.selectedBvh) selectBvh(state.selectedBvh);
}
$('btn-refresh-bvh').onclick = loadBvhClips;

async function uploadBvhFile(file) {
  if (!file) return;
  $('bvh-upload-status').textContent = `Uploading ${file.name} (${(file.size / 1024).toFixed(0)} KB)...`;
  try {
    const buf = await file.arrayBuffer();
    const res = await api(`/api/bvh/upload?name=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: buf,
    });
    $('bvh-upload-status').textContent = `Uploaded ${res.name} · ${res.duration} s · ${res.frames} frames · missing: ${res.missing?.length ? res.missing.join(', ') : 'none'}`;
    toast(`Uploaded ${res.name}!`);
    await loadBvhClips();
    const found = state.bvhClips.find((c) => c.source === 'uploaded' && c.name === res.name);
    if (found) selectBvh(found);
  } catch (e) {
    $('bvh-upload-status').textContent = `Upload failed: ${e.message}`;
    toast(e.message, 4500);
  }
}

$('bvh-file').onchange = (e) => {
  const f = e.target.files?.[0];
  e.target.value = '';
  void uploadBvhFile(f);
};
const drop = $('bvh-drop');
drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  void uploadBvhFile(e.dataTransfer?.files?.[0]);
};

$('btn-bvh-measure').onclick = async () => {
  const c = state.selectedBvh;
  if (!c) return;
  try {
    const info = await api(`/api/bvh/${c.source}/${encodeURIComponent(c.name)}/inspect?startSec=${$('bvh-start').value}&endSec=${$('bvh-end').value}`);
    renderBvhMetrics(info);
  } catch (e) { toast(e.message, 4000); }
};
$('btn-bvh-preview').onclick = async () => {
  const c = state.selectedBvh;
  if (!c) return;
  try {
    const clip = await api(`/api/bvh/${c.source}/${encodeURIComponent(c.name)}/preview?startSec=${$('bvh-start').value}&endSec=${$('bvh-end').value}`);
    showClip(clip);
  } catch (e) { toast(e.message, 4000); }
};
$('btn-bvh-use-train').onclick = () => {
  const c = state.selectedBvh;
  if (!c) return;
  $('job-kind').value = 'walk';
  updateJobFields();
  $('job-bvh').value = `${c.source}:${c.name}`;
  $('w-start').value = $('bvh-start').value;
  $('w-end').value = $('bvh-end').value;
  switchTab('train');
};

// ---------------------------------------------------------------- Training & SSE
function updateJobFields() {
  const k = $('job-kind').value;
  $('job-fields-walk').style.display = k === 'walk' ? '' : 'none';
  $('job-fields-skill').style.display = k === 'balance' || k === 'getup' ? '' : 'none';
  $('job-fields-opt').style.display = k === 'optimize' ? '' : 'none';
  $('job-fields-bvh').style.display = k === 'walk' || k === 'balance' ? '' : 'none';
}
$('job-kind').onchange = updateJobFields;

function renderChart(curve = []) {
  const svg = $('job-chart');
  const pts = curve.filter((p) => Number.isFinite(p.reward));
  if (pts.length < 2) {
    svg.innerHTML = `<text x="300" y="90" text-anchor="middle" fill="#64748b" font-size="13" font-family="ui-monospace,monospace">Reward curve appears as generations complete</text>`;
    return;
  }
  const W = 600, H = 170, pad = 28;
  const xs = pts.map((p) => p.gen);
  const ys = pts.map((p) => p.reward);
  const minX = Math.min(...xs), maxX = Math.max(minX + 1, ...xs);
  const minY = Math.min(0, ...ys), maxY = Math.max(minY + 0.5, ...ys);
  const sx = (x) => pad + ((x - minX) / (maxX - minX)) * (W - pad * 2);
  const sy = (y) => H - pad - ((y - minY) / (maxY - minY)) * (H - pad * 2);
  const poly = pts.map((p) => `${sx(p.gen).toFixed(1)},${sy(p.reward).toFixed(1)}`).join(' ');
  const bestPoly = pts.filter((p) => p.bestReward !== undefined).map((p) => `${sx(p.gen).toFixed(1)},${sy(p.bestReward).toFixed(1)}`).join(' ');
  svg.innerHTML = `
    <line x1="${pad}" y1="${sy(0)}" x2="${W - pad}" y2="${sy(0)}" stroke="rgba(148,175,210,0.2)" />
    ${bestPoly ? `<polyline fill="none" stroke="#34d399" stroke-width="2" stroke-dasharray="4 3" points="${bestPoly}" />` : ''}
    <polyline fill="none" stroke="#60a5fa" stroke-width="2.4" points="${poly}" />
    <text x="${pad}" y="14" fill="#93c5fd" font-size="11" font-family="ui-monospace,monospace">max ${maxY.toFixed(2)} · gens ${minX}→${maxX}</text>
    <text x="${W - pad}" y="14" text-anchor="end" fill="#6ee7b7" font-size="11" font-family="ui-monospace,monospace">blue=cur  green=best</text>
  `;
}

function renderJob(job) {
  state.activeJob = job;
  const running = job && (job.status === 'running' || job.status === 'stopping' || job.status === 'recording');
  $('btn-job-start').disabled = !!running;
  $('btn-job-stop').disabled = !running;
  $('job-status-badge').textContent = job ? `${job.kind} · ${job.status}` : 'idle';
  $('pill-job').style.display = running ? '' : 'none';
  if (running) $('pill-job').textContent = `● ${job.kind} (${job.status})`;
  renderChart(job?.curve || []);
  $('job-log').textContent = job?.logs?.length ? job.logs.join('\n') : 'Ready.';
  $('job-log').scrollTop = $('job-log').scrollHeight;

  const last = job?.curve?.[job.curve.length - 1];
  const stats = [];
  if (last) {
    if (last.gen !== undefined) stats.push(['Gen', `${last.gen}${last.totalGens ? '/' + last.totalGens : ''}`]);
    if (last.reward !== undefined) stats.push(['Reward', last.reward.toFixed(3)]);
    if (last.bestReward !== undefined) stats.push(['Best', last.bestReward.toFixed(3)]);
    if (last.survivedSec !== undefined) stats.push(['Survived', `${last.survivedSec.toFixed(2)} s`]);
    if (last.distM !== undefined) stats.push(['Dist', `${last.distM.toFixed(2)} m`]);
    if (last.speedMps !== undefined) stats.push(['Speed', `${last.speedMps.toFixed(2)} m/s`]);
    if (last.rmsDeg !== undefined) stats.push(['RMS', `${last.rmsDeg}°`]);
  }
  $('job-live-stats').innerHTML = stats.map(([k, v]) => `<div class="stat"><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div></div>`).join('');

  const cbox = $('job-clips-ready');
  if (job?.clips?.length) {
    cbox.innerHTML = job.clips.map((c) => `<button class="btn sm good" data-run-clip="${esc(job.id)}::${esc(c.file)}">▶ ${esc(c.label)}</button>`).join('');
    cbox.querySelectorAll('[data-run-clip]').forEach((b) => {
      b.onclick = async () => {
        const [rid, file] = b.dataset.runClip.split('::');
        const clip = await api(`/api/runs/${encodeURIComponent(rid)}/clip/${encodeURIComponent(file)}`);
        showClip(clip);
      };
    });
  } else cbox.innerHTML = '';
}

function connectSse() {
  const es = new EventSource('/api/jobs/events');
  es.addEventListener('job', (ev) => {
    const job = JSON.parse(ev.data);
    renderJob(job);
    if (job && (job.status === 'done' || job.status === 'failed' || job.status === 'stopped')) {
      loadRuns();
      loadStatus();
    }
  });
  es.addEventListener('log', (ev) => {
    const { line, point } = JSON.parse(ev.data);
    if (!state.activeJob) return;
    state.activeJob.logs.push(line);
    if (point) state.activeJob.curve.push(point);
    const lb = $('job-log');
    lb.textContent = state.activeJob.logs.slice(-160).join('\n');
    lb.scrollTop = lb.scrollHeight;
    if (point) renderJob(state.activeJob);
  });
}

$('btn-job-start').onclick = async () => {
  const kind = $('job-kind').value;
  const bvhVal = $('job-bvh').value || '';
  const sep = bvhVal.indexOf(':');
  const bvhSource = sep > 0 ? bvhVal.slice(0, sep) : 'bundled';
  const bvhName = sep > 0 ? bvhVal.slice(sep + 1) : '';
  const workers = Number($('job-workers').value || 4);
  let params = { workers };
  if (kind === 'walk') {
    params = {
      ...params, bvhSource, bvhName,
      startSec: Number($('w-start').value), endSec: Number($('w-end').value),
      hiddenDim: Number($('w-hidden').value), gens: Number($('w-gens').value),
      pairs: Number($('w-pairs').value), elite: Number($('w-elite').value),
      maxSec: Number($('w-maxsec').value), sigma: Number($('w-sigma').value),
      lr: Number($('w-lr').value), seed: Number($('w-seed').value),
      useScaffold: $('w-scaffold').checked, useCurriculum: $('w-curriculum').checked,
    };
  } else if (kind === 'balance' || kind === 'getup') {
    params = {
      ...params, bvhSource: bvhName ? bvhSource : undefined, bvhName: bvhName || undefined,
      gens: Number($('s-gens').value), pairs: Number($('s-pairs').value),
      elite: Number($('s-elite').value), episodes: Number($('s-ep').value),
      hiddenDim: Number($('s-hidden').value), maxImpulse: Number($('s-imp').value),
      styleWeight: Number($('s-style').value),
    };
  } else if (kind === 'optimize') {
    params = {
      ...params, groups: $('o-groups').value, scenarios: $('o-scenarios').value,
      gens: Number($('o-gens').value), pairs: Number($('o-pairs').value),
      runs: Number($('o-runs').value), seed: Number($('o-seed').value),
      realism: $('o-realism').checked, minAssist: $('o-minassist').checked,
    };
  }
  try {
    const job = await api('/api/jobs/start', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, params }),
    });
    renderJob(job);
    toast(`Started ${kind} training!`);
  } catch (e) { toast(e.message, 4500); }
};

$('btn-job-stop').onclick = async () => {
  try { await api('/api/jobs/stop', { method: 'POST' }); toast('Stopping job...'); }
  catch (e) { toast(e.message); }
};

// ---------------------------------------------------------------- Tune
async function loadTunables() {
  const data = await api('/api/tunables');
  state.tunables = data.items;
  state.tuneGroups = data.groups;
  renderTuneGroups();
  renderTuneList();
  await loadTunePresets();
}

function renderTuneGroups() {
  $('tune-groups').innerHTML = ['all', ...state.tuneGroups].map((g) =>
    `<button class="chip ${state.activeTuneGroup === g ? 'active' : ''}" data-tg="${esc(g)}">${esc(g)}</button>`
  ).join('');
  $('tune-groups').querySelectorAll('[data-tg]').forEach((b) => {
    b.onclick = () => { state.activeTuneGroup = b.dataset.tg; renderTuneGroups(); renderTuneList(); };
  });
}

function renderTuneList() {
  const q = $('tune-search').value.trim().toLowerCase();
  const g = state.activeTuneGroup;
  const rows = state.tunables.filter((it) => {
    if (g !== 'all' && it.group !== g && !q) return false;
    if (q && !it.key.toLowerCase().includes(q) && !it.label.toLowerCase().includes(q) && !it.description.toLowerCase().includes(q)) return false;
    return true;
  }).slice(0, 120);
  $('tune-changed-count').textContent = String(Object.keys(state.tuneOverrides).length);
  $('tune-list').innerHTML = rows.map((it) => {
    const val = state.tuneOverrides[it.key] ?? it.defaultValue;
    const changed = state.tuneOverrides[it.key] !== undefined;
    return `
      <div class="tunable-row">
        <div>
          <div style="font-weight:600;font-size:12.5px;color:${changed ? '#93c5fd' : 'var(--text)'}">${esc(it.label)} <span class="muted mono">${esc(it.unit)}</span></div>
          <div class="muted mono" style="font-size:10.5px">${esc(it.key)}</div>
        </div>
        <input type="range" min="${it.min}" max="${it.max}" step="${it.step}" value="${val}" data-tkey="${esc(it.key)}" />
        <input type="number" min="${it.min}" max="${it.max}" step="${it.step}" value="${val}" data-tnum="${esc(it.key)}" style="padding:4px 6px;font-size:12px" />
      </div>
    `;
  }).join('');
  const setVal = (key, raw) => {
    const item = state.tunables.find((x) => x.key === key);
    if (!item) return;
    const v = Number(raw);
    if (!Number.isFinite(v)) return;
    if (Math.abs(v - item.defaultValue) < 1e-9) delete state.tuneOverrides[key];
    else state.tuneOverrides[key] = v;
    $('tune-changed-count').textContent = String(Object.keys(state.tuneOverrides).length);
    const rng = $('tune-list').querySelector(`[data-tkey="${CSS.escape(key)}"]`);
    const num = $('tune-list').querySelector(`[data-tnum="${CSS.escape(key)}"]`);
    if (rng) rng.value = String(v);
    if (num) num.value = String(v);
  };
  $('tune-list').querySelectorAll('[data-tkey]').forEach((el) => { el.oninput = () => setVal(el.dataset.tkey, el.value); });
  $('tune-list').querySelectorAll('[data-tnum]').forEach((el) => { el.onchange = () => setVal(el.dataset.tnum, el.value); });
}
$('tune-search').oninput = renderTuneList;
$('btn-tune-reset').onclick = () => { state.tuneOverrides = {}; renderTuneList(); toast('All tunables reset to defaults'); };
$('btn-tune-eval').onclick = () => { $('eval-use-tune').checked = true; switchTab('eval'); $('btn-run-batch').click(); };
$('btn-tune-watch').onclick = () => {
  $('rec-scenario').value = 'shove';
  $('rec-use-tune').checked = true;
  $('btn-rec-scenario').click();
};

async function loadTunePresets() {
  const { tunes } = await api('/api/tunes');
  state.tunePresets = tunes;
  const box = $('tune-presets');
  if (!tunes.length) { box.innerHTML = '<span class="muted">No saved presets yet.</span>'; return; }
  box.innerHTML = tunes.map((t) =>
    `<span class="pill" style="display:inline-flex;align-items:center;gap:6px">
      <a href="#" data-load-tune="${esc(t.name)}" style="color:#93c5fd;text-decoration:none">${esc(t.name)} (${t.count})</a>
      <a href="#" data-del-tune="${esc(t.name)}" style="color:#f87171;text-decoration:none">×</a>
    </span>`
  ).join('');
  box.querySelectorAll('[data-load-tune]').forEach((a) => {
    a.onclick = (e) => {
      e.preventDefault();
      const found = state.tunePresets.find((x) => x.name === a.dataset.loadTune);
      if (found) { state.tuneOverrides = { ...found.tunables }; renderTuneList(); toast(`Loaded ${found.name}`); }
    };
  });
  box.querySelectorAll('[data-del-tune]').forEach((a) => {
    a.onclick = async (e) => {
      e.preventDefault();
      await api(`/api/tunes/${encodeURIComponent(a.dataset.delTune)}`, { method: 'DELETE' });
      loadTunePresets();
    };
  });
}
$('btn-tune-save').onclick = async () => {
  const name = $('tune-save-name').value.trim();
  if (!name) return toast('Enter a preset name first');
  try {
    await api('/api/tunes', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, tunables: state.tuneOverrides }),
    });
    $('tune-save-name').value = '';
    toast(`Saved preset "${name}"`);
    loadTunePresets();
  } catch (e) { toast(e.message, 4000); }
};

// ---------------------------------------------------------------- Eval
function formatEvalRegression(r) {
  if (typeof r === 'string') return r;
  if (!r || typeof r !== 'object') return String(r);
  const detail = r.detail ? ` (${r.detail})` : '';
  const base = r.baseline === null || r.baseline === undefined ? '—' : r.baseline;
  const cur = r.current === null || r.current === undefined ? '—' : r.current;
  if ('scenario' in r) return `${r.scenario} ${String(r.metric)}: ${base} → ${cur}${detail}`;
  return `${String(r.what)}: ${base} → ${cur}${detail}`;
}

function evalStatusBadge(status, fallbackPassed = true) {
  const s = status || (fallbackPassed ? 'passed' : 'failed');
  if (s === 'passed') return '<span class="badge good">PASS</span>';
  if (s === 'exploratory') return '<span class="badge warn">EXPLORATORY</span>';
  return '<span class="badge bad">FAIL</span>';
}

function fmtNum(v, digits = 2) {
  return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : '—';
}

function renderBatchResult(data) {
  const status = data.status || (data.regressions?.length || data.unknownScenarios?.length ? 'failed' : 'passed');
  const assist = data.assistSummary;
  const rows = (data.summaries || []).map((s) => {
    const pct = Math.round(s.successRate * 100);
    const cls = pct >= 95 ? 'good' : pct >= 70 ? 'warn' : 'bad';
    const fails = (data.failures?.[s.scenario] || []).slice(0, 3).map((f) =>
      `<button class="btn sm danger" data-watch-fail="${esc(s.scenario)}::${f.seed}">Watch seed ${f.seed}</button>`
    ).join(' ');
    return `<tr>
      <td>${esc(s.scenario)}</td>
      <td style="color:var(--${cls});font-weight:700">${pct}%</td>
      <td>${fmtNum(s.maxIcpMean, 2)} m</td>
      <td>${fmtNum(s.assistWorkMean, 1)} J</td>
      <td>${fmtNum(s.assistImpulseMean, 1)} N·s</td>
      <td>${fmtNum(s.assistAngularImpulseMean, 1)} N·m·s</td>
      <td>${fails || '<span class="muted">none</span>'}</td>
    </tr>`;
  }).join('');
  const reasonsHtml = data.reasons?.length
    ? `<div class="muted" style="color:var(--bad);margin-top:6px">${data.reasons.map((x) => esc(x)).join(' · ')}</div>`
    : '';
  const assistHtml = assist
    ? `<div class="muted mono" style="margin-top:6px">Assist mean: ${fmtNum(assist.workMean, 2)} J · ${fmtNum(assist.linearImpulseMean, 2)} N·s · ${fmtNum(assist.angularImpulseMean, 2)} N·m·s · maxRun: ${fmtNum(assist.maxRunWork, 2)} J${assist.invalidRuns ? ` · invalidRuns: ${assist.invalidRuns}` : ''}</div>`
    : '';
  const regHtml = data.regressions?.length
    ? `<div class="muted" style="color:var(--bad);margin-top:6px">Issues: ${data.regressions.map((r) => esc(formatEvalRegression(r))).join(' | ')}</div>`
    : status === 'passed'
      ? `<div class="muted" style="color:var(--good);margin-top:6px">No regressions vs docs/dms-baseline.json${data.strictZero ? ' · strict-zero passed' : ''}</div>`
      : '';
  const warnHtml = data.baselineWarnings?.length
    ? `<div class="muted" style="color:var(--warn);margin-top:4px">${data.baselineWarnings.map((w) => esc(w)).join(' · ')}</div>`
    : '';
  $('eval-latest-batch').innerHTML = `
    <div class="row" style="margin-bottom:6px">
      ${evalStatusBadge(status)}
      <span class="muted mono">${esc(data.runs)} runs · seed ${esc(data.seed)}${data.strictZero ? ' · strict-zero' : ''}${data.allowSubset ? ' · subset' : ''}</span>
    </div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Scenario</th><th>Pass</th><th>ICP</th><th>Work</th><th>Impulse</th><th>Ang Imp</th><th>Failures</th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="muted">No valid scenarios ran.</td></tr>'}</tbody></table></div>
    ${assistHtml}
    ${reasonsHtml}
    ${regHtml}
    ${warnHtml}
  `;
  $('eval-latest-batch').querySelectorAll('[data-watch-fail]').forEach((b) => {
    b.onclick = () => {
      const [sc, sd] = b.dataset.watchFail.split('::');
      $('rec-scenario').value = sc;
      $('rec-seed').value = sd;
      $('rec-use-tune').checked = $('eval-use-tune').checked;
      $('btn-rec-scenario').click();
    };
  });
}

function renderRealismResult(data) {
  const r = data.report;
  if (!r) return;
  const pct = Math.round((r.score ?? 0) * 100);
  const cov = data.coverage;
  const ac = data.assistCounters || r.assistCounters;
  const status = data.status || (cov && !cov.complete ? 'exploratory' : 'passed');
  const rows = (r.metrics || []).map((m) => `<tr>
    <td>${esc(m.label || m.id)}</td>
    <td class="mono">${m.value === null || m.value === undefined ? '—' : Number(m.value).toFixed(2)} ${esc(m.unit || '')}</td>
    <td class="muted">${m.range ? `${m.range[0]}–${m.range[1]}` : 'info'}</td>
    <td class="mono">${m.samples ?? '—'}</td>
    <td>${m.inRange === true ? '<span class="badge good">in range</span>' : m.inRange === false ? '<span class="badge bad">out</span>' : '<span class="badge">info</span>'}${m.status && m.status !== 'measured' ? ` <span class="badge warn">${esc(m.status)}</span>` : ''}</td>
  </tr>`).join('');
  const covHtml = cov
    ? `<span class="badge ${cov.complete ? 'good' : 'warn'}">coverage ${cov.coveredMetrics}/${cov.requiredMetrics}${cov.complete ? '' : ' (incomplete)'}</span>`
    : '';
  const assistHtml = ac
    ? `<div class="muted mono" style="margin-top:6px">Assist total: ${fmtNum(ac.work, 2)} J · ${fmtNum(ac.linearImpulse, 2)} N·s · ${fmtNum(ac.angularImpulse, 2)} N·m·s · maxRun: ${fmtNum(ac.maxRunWork, 2)} J${ac.invalidRuns ? ` · invalidRuns: ${ac.invalidRuns}` : ''}</div>`
    : '';
  const missingHtml = cov?.missingMetrics?.length
    ? `<div class="muted" style="color:var(--warn);margin-top:4px">Missing required metrics: ${esc(cov.missingMetrics.join(', '))}</div>`
    : '';
  const violHtml = data.strictZeroViolations?.length
    ? `<div class="muted" style="color:var(--bad);margin-top:4px">Strict-zero violations: ${data.strictZeroViolations.map((v) => esc(v)).join(' | ')}</div>`
    : '';
  const regHtml = data.regressions?.length
    ? `<div class="muted" style="color:var(--bad);margin-top:4px">Regressions: ${data.regressions.map((x) => esc(formatEvalRegression(x))).join(' | ')}</div>`
    : '';
  const warnHtml = data.baselineWarnings?.length
    ? `<div class="muted" style="color:var(--warn);margin-top:4px">${data.baselineWarnings.map((w) => esc(w)).join(' · ')}</div>`
    : '';
  $('eval-latest-realism').innerHTML = `
    <div class="row" style="margin-bottom:6px">
      ${evalStatusBadge(status)}
      <span class="badge ${pct >= 60 ? 'good' : 'warn'}" style="font-size:12.5px">${pct}% in range (${r.inRange ?? 0}/${r.scored ?? 0})</span>
      ${covHtml}
      <span class="muted mono">${esc(data.runs ?? r.runs ?? '—')} runs · seed ${esc(data.seed ?? r.seed ?? '—')}${data.strictZero ? ' · strict-zero' : ''}</span>
    </div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Metric</th><th>Value</th><th>Cited Range</th><th>N</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${assistHtml}
    ${missingHtml}
    ${violHtml}
    ${regHtml}
    ${warnHtml}
  `;
}

$('btn-run-batch').onclick = async () => {
  try {
    toast('Running batch suite...');
    const rawScenarios = $('eval-scenarios').value.trim();
    const scenarios = rawScenarios ? rawScenarios.split(',').map((s) => s.trim()).filter(Boolean) : undefined;
    const data = await api('/api/eval/batch', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scenarios,
        runs: Number($('eval-runs').value || 16),
        seed: Number($('eval-seed').value || 1),
        strictZero: $('eval-strict-zero').checked,
        allowSubset: $('eval-subset').checked,
        tune: $('eval-use-tune').checked ? state.tuneOverrides : null,
      }),
    });
    renderBatchResult(data);
    loadEvalHistory();
    toast(data.status === 'failed' ? 'Batch evaluation finished with failures.' : data.status === 'exploratory' ? 'Exploratory batch complete.' : 'Batch evaluation passed!', 3500);
  } catch (e) { toast(e.message, 4500); }
};

$('btn-run-realism').onclick = async () => {
  try {
    toast('Running realism probe...');
    const data = await api('/api/eval/realism', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        runs: Number($('eval-runs').value || 24),
        seed: Number($('eval-seed').value || 1),
        strictZero: $('eval-strict-zero').checked,
        tune: $('eval-use-tune').checked ? state.tuneOverrides : null,
      }),
    });
    renderRealismResult(data);
    loadEvalHistory();
    toast(data.status === 'failed' ? 'Realism probe failed gate.' : data.status === 'exploratory' ? 'Realism probe complete (exploratory coverage).' : 'Realism probe passed!', 3500);
  } catch (e) { toast(e.message, 4500); }
};

async function loadEvalHistory() {
  const { evals } = await api('/api/eval/history');
  $('eval-history').innerHTML = evals.length ? evals.map((e) => {
    const title = e.kind === 'realism'
      ? `Realism ${Math.round((e.report?.score ?? 0) * 100)}%`
      : `Batch (${e.runs} runs · seed ${e.seed ?? 1})`;
    const covText = e.kind === 'realism' && e.coverage
      ? ` · cov ${e.coverage.coveredMetrics}/${e.coverage.requiredMetrics}`
      : '';
    return `
    <div class="item">
      <div class="item-head">
        <span class="item-title">${esc(title)}</span>
        <span class="row" style="margin:0;gap:4px">
          ${e.strictZero ? '<span class="badge blue">strict-zero</span>' : ''}
          ${e.status ? evalStatusBadge(e.status) : ''}
          <span class="muted mono">${esc((e.timestamp || '').slice(0, 19).replace('T', ' '))}</span>
        </span>
      </div>
      <div class="muted mono">${e.hasTune ? `${e.tuneCount} tune overrides` : 'default tunables'}${covText}${e.reasons?.length ? ` · ${esc(e.reasons[0])}` : ''}</div>
    </div>
  `;
  }).join('') : '<div class="muted">No evaluation history yet.</div>';
}
$('btn-refresh-eval').onclick = loadEvalHistory;

// ---------------------------------------------------------------- Runs & Status
async function loadRuns() {
  const { runs } = await api('/api/runs');
  state.runs = runs;
  const box = $('runs-list');
  if (!runs.length) {
    box.innerHTML = '<div class="muted">No runs yet. Start a training job from the Train tab!</div>';
    return;
  }
  box.innerHTML = runs.map((r) => `
    <div class="item">
      <div class="item-head">
        <span class="item-title">${esc(r.kind)} · ${esc(r.params?.bvhName || r.id.slice(0, 19))}</span>
        <span class="badge ${r.status === 'done' ? 'good' : r.status === 'failed' ? 'bad' : 'blue'}">${esc(r.status)}</span>
      </div>
      <div class="muted mono">${esc((r.startedAt || '').slice(0, 19).replace('T', ' '))}${r.final?.distanceM !== undefined ? ` · unseen ${r.final.distanceM.toFixed(2)} m / ${r.final.survivedSec.toFixed(2)} s` : ''}</div>
      <div class="row" style="margin:2px 0 0">
        ${(r.clips || []).slice(0, 3).map((c) => `<button class="btn sm" data-rclip="${esc(r.id)}::${esc(c.file)}">▶ ${esc(c.label.split('(')[0].trim())}</button>`).join('')}
        ${r.hasCheckpoint && ['walk', 'balance', 'getup'].includes(r.kind) ? `<button class="btn sm good" data-promote="${esc(r.id)}">Promote</button>` : ''}
        ${r.hasCheckpoint ? `<a class="btn sm" href="/api/runs/${encodeURIComponent(r.id)}/checkpoint" style="text-decoration:none">JSON</a>` : ''}
        <button class="btn sm danger" data-del-run="${esc(r.id)}">Delete</button>
      </div>
    </div>
  `).join('');

  box.querySelectorAll('[data-rclip]').forEach((b) => {
    b.onclick = async () => {
      const [id, file] = b.dataset.rclip.split('::');
      const clip = await api(`/api/runs/${encodeURIComponent(id)}/clip/${encodeURIComponent(file)}`);
      showClip(clip);
    };
  });
  box.querySelectorAll('[data-promote]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('Write these trained weights into src/physics/*.ts (with backup in data/dms-workbench/backups/)?')) return;
      try {
        const res = await api(`/api/runs/${encodeURIComponent(b.dataset.promote)}/promote`, { method: 'POST' });
        toast(`Promoted into ${res.file}! Now tap Rebuild dist/.`, 4500);
        loadStatus();
      } catch (e) { toast(e.message, 4500); }
    };
  });
  box.querySelectorAll('[data-del-run]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('Delete this run and its clips?')) return;
      await api(`/api/runs/${encodeURIComponent(b.dataset.delRun)}`, { method: 'DELETE' });
      loadRuns();
    };
  });
}
$('btn-refresh-runs').onclick = loadRuns;

async function loadStatus() {
  const s = await api('/api/status');
  $('eng-ver').textContent = `v${s.engineVersion}`;
  if (s.evalOnly) {
    document.body.classList.add('eval-only');
    for (const tab of document.querySelectorAll('#tabs button')) {
      tab.style.display = tab.dataset.tab === 'eval' ? '' : 'none';
    }
    $('eval-use-tune').closest('label').style.display = 'none';
    $('eng-ver').textContent += ' · evaluation preview';
    switchTab('eval');
  }
  $('pill-host').textContent = `${s.host} · ${s.cores}c · ${s.memFreeGb}/${s.memTotalGb} GB`;
  const pd = $('pill-dist');
  pd.textContent = s.dist.stale ? 'dist stale!' : 'dist ok';
  pd.classList.toggle('warn', s.dist.stale);
  pd.title = s.dist.reason || 'dist/ is up to date';
  $('job-workers').max = String(s.cores);
  if (Number($('job-workers').value) > s.cores) $('job-workers').value = String(Math.max(1, s.cores - 1));
  $('sys-stats').innerHTML = [
    ['Host', s.host],
    ['Cores', s.cores],
    ['Load 1m', s.loadAvg[0]],
    ['RAM free', `${s.memFreeGb} GB`],
    ['Uploaded BVH', s.counts.uploadedBvh],
    ['Saved Runs', s.counts.runs],
    ['Presets', s.counts.tunes],
    ['Clips', s.counts.clips],
  ].map(([k, v]) => `<div class="stat"><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div></div>`).join('');
  return s;
}
$('btn-refresh-status').onclick = loadStatus;
$('btn-rebuild-dist').onclick = async () => {
  try {
    const job = await api('/api/jobs/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'rebuild' }) });
    renderJob(job);
    switchTab('train');
    toast('Rebuilding dist/...');
  } catch (e) { toast(e.message, 4000); }
};

// ---------------------------------------------------------------- Boot
(async function init() {
  try {
    const status = await loadStatus();
    if (status.evalOnly) return await loadEvalHistory();
    await Promise.all([loadBvhClips(), loadSavedClips(), loadTunables(), loadRuns(), loadEvalHistory()]);
    connectSse();
  } catch (e) {
    toast(`Startup error: ${e.message}`, 5000);
  }
})();
