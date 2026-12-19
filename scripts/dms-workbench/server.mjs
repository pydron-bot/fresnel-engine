/**
 * Fresnel DMS Workbench — self-hosted web backend for uploading BVH clips,
 * training zero-assist neural policies & ARS tunables, watching 3D rollout clips,
 * running batch/realism evaluations, and promoting checkpoints directly on hive1.
 *
 * Usage:
 *   npm run dms:workbench
 *   HOST=127.0.0.1 PORT=4310 node scripts/dms-workbench/server.mjs
 *
 * Zero external npm dependencies; spawns existing `scripts/dms-*.mjs` trainers
 * and `scripts/dms-workbench/sim-worker.mjs` so HTTP/SSE always stays responsive.
 */
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { availableParallelism, cpus, freemem, hostname, loadavg, totalmem } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeEvalParams } from './eval-helpers.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '../..');
const publicDir = resolve(__dirname, 'public');
const simWorkerPath = resolve(__dirname, 'sim-worker.mjs');
const bundledCmuDir = resolve(rootDir, 'docs/dms/references/cmu');
const bundledRefDir = resolve(rootDir, 'docs/dms/references');

const dataRoot = resolve(rootDir, 'data/dms-workbench');
const uploadBvhDir = join(dataRoot, 'bvh');
const runsDir = join(dataRoot, 'runs');
const tunesDir = join(dataRoot, 'tunes');
const clipsDir = join(dataRoot, 'clips');
const evalDir = join(dataRoot, 'evals');
const backupDir = join(dataRoot, 'backups');

for (const d of [dataRoot, uploadBvhDir, runsDir, tunesDir, clipsDir, evalDir, backupDir]) {
  mkdirSync(d, { recursive: true });
}

const evalOnly = process.env.DMS_EVAL_ONLY === '1';
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 4310);
const PUBLIC_URL = process.env.PUBLIC_URL || `http://hive1.tail078432.ts.net:${PORT}`;
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const MAX_CORES = typeof availableParallelism === 'function' ? availableParallelism() : cpus().length;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const safeName = (s) =>
  String(s ?? '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);

const runIdNow = (prefix) => {
  const iso = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const rand = Math.random().toString(36).slice(2, 6);
  return `${iso}-${safeName(prefix)}-${rand}`;
};

function checkDistStale() {
  const distEntry = resolve(rootDir, 'dist/kits/characters/index.js');
  if (!existsSync(distEntry)) return { stale: true, reason: 'dist/kits/characters/index.js missing' };
  const distMtime = statSync(distEntry).mtimeMs;
  const srcDir = resolve(rootDir, 'src/physics');
  if (!existsSync(srcDir)) return { stale: false, reason: null };
  let newest = null;
  let newestTime = distMtime;
  for (const f of readdirSync(srcDir)) {
    if (!f.endsWith('.ts')) continue;
    const m = statSync(join(srcDir, f)).mtimeMs;
    if (m > newestTime + 1000) {
      newestTime = m;
      newest = f;
    }
  }
  return newest ? { stale: true, reason: `src/physics/${newest} is newer than dist/` } : { stale: false, reason: null };
}

function resolveBvhPath(source, name) {
  const clean = basename(String(name ?? ''));
  if (!clean || !clean.toLowerCase().endsWith('.bvh')) throw new Error('Invalid BVH filename');
  if (source === 'uploaded') {
    const p = resolve(uploadBvhDir, clean);
    if (!p.startsWith(uploadBvhDir + '/')) throw new Error('Invalid path');
    return p;
  }
  if (clean === 'athletic-stand.bvh') return resolve(bundledRefDir, clean);
  const p = resolve(bundledCmuDir, clean);
  if (!p.startsWith(bundledCmuDir + '/')) throw new Error('Invalid path');
  return p;
}

function callSimWorker(cmd, payload = {}) {
  return new Promise((resolveP, rejectP) => {
    const child = spawn(process.execPath, [simWorkerPath, cmd], {
      cwd: rootDir,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const outChunks = [];
    const errChunks = [];
    child.stdout.on('data', (c) => outChunks.push(c));
    child.stderr.on('data', (c) => errChunks.push(c));
    child.on('error', rejectP);
    child.on('close', (code) => {
      if (code !== 0) {
        const errText = Buffer.concat(errChunks).toString('utf8').trim() || `sim-worker exited ${code}`;
        return rejectP(new Error(errText));
      }
      try {
        resolveP(JSON.parse(Buffer.concat(outChunks).toString('utf8')));
      } catch (e) {
        rejectP(new Error(`Invalid JSON from sim-worker: ${e.message}`));
      }
    });
    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

// ------------------------------------------------------------------ SSE & active job

/** @type {Set<import('node:http').ServerResponse>} */
const sseClients = new Set();

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

setInterval(() => {
  for (const res of sseClients) {
    try {
      res.write(': keepalive\n\n');
    } catch {
      sseClients.delete(res);
    }
  }
}, 20000).unref();

/** @type {null | { id: string; kind: string; status: string; startedAt: string; finishedAt?: string; params: any; logs: string[]; curve: any[]; proc: any; dir: string; exitCode?: number; error?: string; clips?: any[]; final?: any }} */
let activeJob = null;

function publicJobSummary(j) {
  if (!j) return null;
  return {
    id: j.id,
    kind: j.kind,
    status: j.status,
    startedAt: j.startedAt,
    finishedAt: j.finishedAt ?? null,
    params: j.params,
    curve: j.curve,
    logs: j.logs.slice(-160),
    exitCode: j.exitCode ?? null,
    error: j.error ?? null,
    clips: j.clips ?? [],
    final: j.final ?? null,
  };
}

function parseLogLineForCurve(kind, line) {
  if (kind === 'walk') {
    const m = line.match(/gen\s+(\d+)\/(\d+)\s+\|\s+rew=([-\d.]+)\s+\(best\s+([-\d.]+)\)\s+\|\s+survived=([-\d.]+)s\/[-\d.]+s\s+\|\s+dist=([-\d.]+)m\s+\|\s+speed=([-\d.]+)\s+m\/s\s+\|\s+rms=([-\d.]+)/);
    if (m) {
      return {
        gen: Number(m[1]),
        totalGens: Number(m[2]),
        reward: Number(m[3]),
        bestReward: Number(m[4]),
        survivedSec: Number(m[5]),
        distM: Number(m[6]),
        speedMps: Number(m[7]),
        rmsDeg: Number(m[8]),
      };
    }
    const base = line.match(/Baseline.*rew=([-\d.]+).*survived=([-\d.]+)s.*dist=([-\d.]+)m.*speed=([-\d.]+).*poseRMS=([-\d.]+)/);
    if (base) {
      return {
        gen: 0,
        reward: Number(base[1]),
        bestReward: Number(base[1]),
        survivedSec: Number(base[2]),
        distM: Number(base[3]),
        speedMps: Number(base[4]),
        rmsDeg: Number(base[5]),
        baseline: true,
      };
    }
  } else if (kind === 'balance' || kind === 'getup') {
    const m = line.match(/gen\s+(\d+)\/(\d+)\s+\|\s+.*?score=([-\d.]+)|gen\s+(\d+)\/(\d+)\s+\|\s+rew=([-\d.]+)/i);
    if (m) {
      return {
        gen: Number(m[1] ?? m[4]),
        totalGens: Number(m[2] ?? m[5]),
        reward: Number(m[3] ?? m[6]),
      };
    }
  } else if (kind === 'optimize') {
    const m = line.match(/gen\s+(\d+)\/(\d+).*?best\s+([-\d.]+)|gen\s+(\d+)\/(\d+).*?score=([-\d.]+)/i);
    if (m) {
      return {
        gen: Number(m[1] ?? m[4]),
        totalGens: Number(m[2] ?? m[5]),
        reward: Number(m[3] ?? m[6]),
      };
    }
  }
  return null;
}

function saveJobMeta(job) {
  const metaPath = join(job.dir, 'meta.json');
  writeFileSync(metaPath, JSON.stringify(publicJobSummary(job), null, 2));
}

function startJob(kind, params = {}) {
  if (activeJob && activeJob.status === 'running') {
    throw new Error(`Job "${activeJob.id}" is already running. Stop it first.`);
  }
  const id = runIdNow(kind);
  const dir = join(runsDir, id);
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(dir, 'clips'), { recursive: true });

  const workers = Math.max(1, Math.min(MAX_CORES, Number(params.workers || Math.max(1, MAX_CORES - 1))));
  let cmd = process.execPath;
  let args = [];
  let checkpointPath = null;
  let bvhPath = null;

  if (kind === 'walk') {
    const src = params.bvhSource === 'uploaded' ? 'uploaded' : 'bundled';
    const bvhName = params.bvhName || 'cmu-02_01-walk.bvh';
    bvhPath = resolveBvhPath(src, bvhName);
    if (!existsSync(bvhPath)) throw new Error(`BVH not found: ${bvhName}`);
    checkpointPath = join(dir, 'checkpoint.json');
    args = [
      resolve(rootDir, 'scripts/dms-train-walk.mjs'),
      '--bvh', bvhPath,
      '--start-sec', String(Number(params.startSec ?? 0.3)),
      '--end-sec', String(Number(params.endSec ?? 1.4)),
      '--hidden', String(Number(params.hiddenDim ?? 24)),
      '--gens', String(Math.max(1, Math.min(500, Number(params.gens ?? 60)))),
      '--pairs', String(Math.max(4, Math.min(128, Number(params.pairs ?? 32)))),
      '--elite', String(Math.max(2, Number(params.elite ?? 8))),
      '--max-sec', String(Math.max(1, Math.min(12, Number(params.maxSec ?? 8)))),
      '--sigma', String(Number(params.sigma ?? 0.08)),
      '--lr', String(Number(params.lr ?? 0.06)),
      '--decay', String(Number(params.decay ?? 0.004)),
      '--seed', String(Number(params.seed ?? 123)),
      '--workers', String(workers),
      '--out', checkpointPath,
    ];
    if (params.useScaffold === false) args.push('--no-scaffold');
    else args.push('--scaffold');
    if (params.useCurriculum === false) args.push('--no-curriculum');
    else args.push('--curriculum');
  } else if (kind === 'balance') {
    checkpointPath = join(dir, 'checkpoint.json');
    args = [
      resolve(rootDir, 'scripts/dms-train.mjs'),
      '--gens', String(Math.max(1, Math.min(500, Number(params.gens ?? 60)))),
      '--pairs', String(Math.max(4, Math.min(128, Number(params.pairs ?? 36)))),
      '--elite', String(Math.max(2, Number(params.elite ?? 10))),
      '--episodes', String(Math.max(1, Math.min(24, Number(params.episodes ?? 6)))),
      '--hidden', String(Number(params.hiddenDim ?? 0)),
      '--max-impulse', String(Number(params.maxImpulse ?? 40)),
      '--sigma', String(Number(params.sigma ?? 0.22)),
      '--lr', String(Number(params.lr ?? 0.14)),
      '--seed', String(Number(params.seed ?? 42)),
      '--workers', String(workers),
      '--out', checkpointPath,
    ];
    if (params.bvhName) {
      const src = params.bvhSource === 'uploaded' ? 'uploaded' : 'bundled';
      bvhPath = resolveBvhPath(src, params.bvhName);
      if (existsSync(bvhPath)) {
        args.push('--bvh', bvhPath, '--style-weight', String(Number(params.styleWeight ?? 0.6)));
      }
    }
  } else if (kind === 'getup') {
    checkpointPath = join(dir, 'checkpoint.json');
    args = [
      resolve(rootDir, 'scripts/dms-train-getup.mjs'),
      '--gens', String(Math.max(1, Math.min(500, Number(params.gens ?? 60)))),
      '--pairs', String(Math.max(4, Math.min(128, Number(params.pairs ?? 36)))),
      '--elite', String(Math.max(2, Number(params.elite ?? 10))),
      '--episodes', String(Math.max(1, Math.min(24, Number(params.episodes ?? 6)))),
      '--seed', String(Number(params.seed ?? 42)),
      '--workers', String(workers),
      '--out', checkpointPath,
    ];
  } else if (kind === 'optimize') {
    checkpointPath = join(dir, 'tuned.json');
    const groups = String(params.groups || 'balance').trim();
    const scenarios = String(params.scenarios || 'shove,ledge').trim();
    args = [
      resolve(rootDir, 'scripts/dms-optimize.mjs'),
      '--groups', groups,
      '--scenarios', scenarios,
      '--gens', String(Math.max(1, Math.min(200, Number(params.gens ?? 20)))),
      '--pairs', String(Math.max(4, Math.min(64, Number(params.pairs ?? 12)))),
      '--elite', String(Math.max(2, Number(params.elite ?? 4))),
      '--runs', String(Math.max(1, Math.min(48, Number(params.runs ?? 8)))),
      '--sigma', String(Number(params.sigma ?? 0.12)),
      '--lr', String(Number(params.lr ?? 0.08)),
      '--seed', String(Number(params.seed ?? 1)),
      '--workers', String(workers),
      '--out', checkpointPath,
    ];
    if (params.realism) args.push('--realism');
    if (params.minAssist) args.push('--min-assist');
    if (params.baseTune && existsSync(join(tunesDir, basename(params.baseTune)))) {
      args.push('--tune', join(tunesDir, basename(params.baseTune)));
    }
  } else if (kind === 'rebuild') {
    cmd = 'npm';
    args = ['run', 'build'];
  } else {
    throw new Error(`Unknown job kind: ${kind}`);
  }

  const job = {
    id,
    kind,
    status: 'running',
    startedAt: new Date().toISOString(),
    params: { ...params, workers },
    logs: [],
    curve: [],
    clips: [],
    final: null,
    dir,
    proc: null,
  };
  activeJob = job;
  saveJobMeta(job);
  broadcast('job', publicJobSummary(job));

  const proc = spawn(cmd, args, { cwd: rootDir, stdio: ['ignore', 'pipe', 'pipe'] });
  job.proc = proc;

  let lineBufOut = '';
  let lineBufErr = '';
  const handleLine = (raw, isErr = false) => {
    const line = (isErr ? `[err] ${raw}` : raw).trimEnd();
    if (!line) return;
    job.logs.push(line);
    if (job.logs.length > 600) job.logs.shift();
    const pt = !isErr ? parseLogLineForCurve(kind, raw) : null;
    if (pt) job.curve.push(pt);
    broadcast('log', { id: job.id, line, point: pt });
  };

  proc.stdout.on('data', (chunk) => {
    lineBufOut += chunk.toString('utf8');
    const lines = lineBufOut.split(/\r?\n/);
    lineBufOut = lines.pop() ?? '';
    for (const l of lines) handleLine(l, false);
  });
  proc.stderr.on('data', (chunk) => {
    lineBufErr += chunk.toString('utf8');
    const lines = lineBufErr.split(/\r?\n/);
    lineBufErr = lines.pop() ?? '';
    for (const l of lines) handleLine(l, true);
  });

  proc.on('close', async (code) => {
    if (lineBufOut) handleLine(lineBufOut, false);
    if (lineBufErr) handleLine(lineBufErr, true);
    job.exitCode = code ?? -1;
    job.proc = null;

    if (job.status === 'stopping') {
      job.status = 'stopped';
    } else if (code === 0) {
      job.status = 'recording';
      broadcast('job', publicJobSummary(job));

      // Post-job clip recording & metadata capture for instant visual review!
      try {
        if (checkpointPath && existsSync(checkpointPath)) {
          const ckpt = JSON.parse(readFileSync(checkpointPath, 'utf8'));
          job.final = ckpt.final ?? ckpt.score ?? null;

          if (kind === 'walk' && bvhPath && ckpt.weightsB64) {
            handleLine('Recording 3D replay clips (baseline, best train, unseen phases)...');
            const specs = [
              { file: 'baseline.json', label: 'Baseline (pure BVH, no NN)', zeroResidual: true, startPhase: 0, maxSec: Math.max(4, Number(params.maxSec ?? 5)) },
              { file: 'best-train.json', label: 'Trained MLP (phase 0.00)', zeroResidual: false, startPhase: 0, maxSec: 8 },
              { file: 'unseen-0.10.json', label: 'Unseen phase 0.10', zeroResidual: false, startPhase: 0.1, maxSec: 8 },
              { file: 'unseen-0.35.json', label: 'Unseen phase 0.35', zeroResidual: false, startPhase: 0.35, maxSec: 8 },
              { file: 'unseen-0.60.json', label: 'Unseen phase 0.60', zeroResidual: false, startPhase: 0.6, maxSec: 8 },
              { file: 'unseen-0.85.json', label: 'Unseen phase 0.85', zeroResidual: false, startPhase: 0.85, maxSec: 8 },
            ];
            for (const sp of specs) {
              const clip = await callSimWorker('recordWalkClip', {
                bvhPath,
                startSec: Number(params.startSec ?? 0.3),
                endSec: Number(params.endSec ?? 1.4),
                weightsB64: sp.zeroResidual ? null : ckpt.weightsB64,
                hiddenDim: Number(ckpt.hiddenDim ?? params.hiddenDim ?? 24),
                maxSec: sp.maxSec,
                startPhase: sp.startPhase,
                zeroResidual: sp.zeroResidual,
                useScaffold: ckpt.useScaffold ?? (params.useScaffold !== false),
                label: sp.label,
              });
              writeFileSync(join(dir, 'clips', sp.file), JSON.stringify(clip));
              job.clips.push({ file: sp.file, label: sp.label, summary: clip.summary });
            }
          } else if (kind === 'optimize') {
            handleLine('Recording post-optimize shove & ledge clips...');
            const tune = ckpt.tunables ?? ckpt;
            for (const scId of String(params.scenarios || 'shove,ledge').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 3)) {
              const clip = await callSimWorker('recordScenarioClip', {
                scenarioId: scId,
                seed: Number(params.seed ?? 1),
                tune,
                label: `Optimized · ${scId}`,
              });
              const file = `opt-${safeName(scId)}.json`;
              writeFileSync(join(dir, 'clips', file), JSON.stringify(clip));
              job.clips.push({ file, label: clip.label, summary: clip.summary });
            }
          }
        }
      } catch (e) {
        handleLine(`Post-job clip recording failed: ${e.message}`, true);
      }
      job.status = 'done';
    } else {
      job.status = 'failed';
      job.error = `Exited with code ${code}`;
    }
    job.finishedAt = new Date().toISOString();
    writeFileSync(join(dir, 'run.log'), job.logs.join('\n'));
    saveJobMeta(job);
    broadcast('job', publicJobSummary(job));
  });

  proc.on('error', (err) => {
    job.status = 'failed';
    job.error = err.message;
    job.finishedAt = new Date().toISOString();
    job.proc = null;
    saveJobMeta(job);
    broadcast('job', publicJobSummary(job));
  });

  return publicJobSummary(job);
}

// ------------------------------------------------------------------ Helpers

const bvhInspectCache = new Map();

async function listBvhClips() {
  const results = [];
  const addFile = async (source, fullPath, name) => {
    const st = statSync(fullPath);
    const cacheKey = `${fullPath}:${st.mtimeMs}:${st.size}`;
    let info = bvhInspectCache.get(cacheKey);
    if (!info) {
      try {
        info = await callSimWorker('inspectBvh', { bvhPath: fullPath });
        bvhInspectCache.set(cacheKey, info);
      } catch (err) {
        info = { error: err.message, missing: [], duration: 0, frames: 0, fps: 0 };
      }
    }
    results.push({
      source,
      name,
      sizeBytes: st.size,
      mtime: st.mtime.toISOString(),
      ...info,
    });
  };

  if (existsSync(bundledCmuDir)) {
    for (const f of readdirSync(bundledCmuDir).sort()) {
      if (f.toLowerCase().endsWith('.bvh')) await addFile('bundled', join(bundledCmuDir, f), f);
    }
  }
  const synth = join(bundledRefDir, 'athletic-stand.bvh');
  if (existsSync(synth)) await addFile('bundled', synth, 'athletic-stand.bvh');

  if (existsSync(uploadBvhDir)) {
    for (const f of readdirSync(uploadBvhDir).sort()) {
      if (f.toLowerCase().endsWith('.bvh')) await addFile('uploaded', join(uploadBvhDir, f), f);
    }
  }
  return results;
}

function listRuns() {
  if (!existsSync(runsDir)) return [];
  const out = [];
  for (const d of readdirSync(runsDir).sort().reverse()) {
    const metaPath = join(runsDir, d, 'meta.json');
    if (!existsSync(metaPath)) continue;
    try {
      const m = JSON.parse(readFileSync(metaPath, 'utf8'));
      const hasCkpt = existsSync(join(runsDir, d, 'checkpoint.json')) || existsSync(join(runsDir, d, 'tuned.json'));
      out.push({ ...m, hasCheckpoint: hasCkpt });
    } catch {
      // skip corrupt metadata
    }
  }
  return out;
}

function listTunes() {
  if (!existsSync(tunesDir)) return [];
  const out = [];
  for (const f of readdirSync(tunesDir).sort()) {
    if (!f.endsWith('.json')) continue;
    try {
      const data = JSON.parse(readFileSync(join(tunesDir, f), 'utf8'));
      const map = data.tunables && typeof data.tunables === 'object' ? data.tunables : data;
      out.push({
        name: f.replace(/\.json$/i, ''),
        file: f,
        count: Object.keys(map).length,
        tunables: map,
        notes: data.notes ?? '',
        savedAt: statSync(join(tunesDir, f)).mtime.toISOString(),
      });
    } catch {
      // skip corrupt
    }
  }
  return out;
}

function listSavedClips() {
  if (!existsSync(clipsDir)) return [];
  const out = [];
  for (const f of readdirSync(clipsDir).sort().reverse()) {
    if (!f.endsWith('.json')) continue;
    try {
      const d = JSON.parse(readFileSync(join(clipsDir, f), 'utf8'));
      out.push({
        id: f.replace(/\.json$/i, ''),
        file: f,
        kind: d.kind,
        label: d.label,
        duration: d.duration,
        frameCount: d.frames?.length ?? 0,
        summary: d.summary ?? {},
        savedAt: statSync(join(clipsDir, f)).mtime.toISOString(),
      });
    } catch {
      // skip corrupt
    }
  }
  return out;
}

function listEvalHistory() {
  if (!existsSync(evalDir)) return [];
  const out = [];
  for (const f of readdirSync(evalDir).sort().reverse().slice(0, 30)) {
    if (!f.endsWith('.json')) continue;
    try {
      out.push({ id: f.replace(/\.json$/i, ''), ...JSON.parse(readFileSync(join(evalDir, f), 'utf8')) });
    } catch {
      // skip corrupt
    }
  }
  return out;
}

function readJsonBody(req, limitBytes = 2 * 1024 * 1024) {
  return new Promise((resolveP, rejectP) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limitBytes) {
        req.destroy();
        return rejectP(new Error('Body too large'));
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const s = Buffer.concat(chunks).toString('utf8');
        resolveP(s.trim() ? JSON.parse(s) : {});
      } catch (e) {
        rejectP(new Error(`Invalid JSON body: ${e.message}`));
      }
    });
    req.on('error', rejectP);
  });
}

function readRawBody(req, limitBytes = MAX_UPLOAD_BYTES) {
  return new Promise((resolveP, rejectP) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limitBytes) {
        req.destroy();
        return rejectP(new Error(`File exceeds ${(limitBytes / 1024 / 1024).toFixed(0)} MB limit`));
      }
      chunks.push(c);
    });
    req.on('end', () => resolveP(Buffer.concat(chunks)));
    req.on('error', rejectP);
  });
}

const sendJson = (res, status, data) => {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
};

// Cache tunables once per process (refreshed on rebuild)
let tunablesCache = null;
let evaluating = false;

// ------------------------------------------------------------------ HTTP Router

const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const p = u.pathname;
    const method = req.method || 'GET';

    if (evalOnly && method !== 'GET' &&
        !(method === 'POST' && (p === '/api/eval/batch' || p === '/api/eval/realism'))) {
      return sendJson(res, 403, { error: 'This Workbench preview only runs evaluations.' });
    }

    // SSE stream
    if (p === '/api/jobs/events' && method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      res.write(`event: job\ndata: ${JSON.stringify(publicJobSummary(activeJob))}\n\n`);
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    if (p === '/api/status' && method === 'GET') {
      const dist = checkDistStale();
      const pkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf8'));
      return sendJson(res, 200, {
        engineVersion: pkg.version,
        evalOnly,
        host: hostname(),
        publicUrl: PUBLIC_URL,
        cores: MAX_CORES,
        loadAvg: loadavg().map((n) => Math.round(n * 100) / 100),
        memFreeGb: Math.round((freemem() / 1e9) * 10) / 10,
        memTotalGb: Math.round((totalmem() / 1e9) * 10) / 10,
        dist,
        activeJob: publicJobSummary(activeJob),
        counts: {
          uploadedBvh: existsSync(uploadBvhDir) ? readdirSync(uploadBvhDir).filter((f) => f.endsWith('.bvh')).length : 0,
          runs: existsSync(runsDir) ? readdirSync(runsDir).length : 0,
          tunes: existsSync(tunesDir) ? readdirSync(tunesDir).filter((f) => f.endsWith('.json')).length : 0,
          clips: existsSync(clipsDir) ? readdirSync(clipsDir).filter((f) => f.endsWith('.json')).length : 0,
        },
      });
    }

    if (p === '/api/bvh' && method === 'GET') {
      return sendJson(res, 200, { clips: await listBvhClips() });
    }

    if (p === '/api/bvh/upload' && method === 'POST') {
      const rawName = u.searchParams.get('name') || 'upload.bvh';
      let clean = safeName(rawName);
      if (!clean.toLowerCase().endsWith('.bvh')) clean += '.bvh';
      const buf = await readRawBody(req);
      const text = buf.toString('utf8');
      if (!text.includes('HIERARCHY') || !text.includes('MOTION')) {
        return sendJson(res, 400, { error: 'Not a valid BVH file (missing HIERARCHY / MOTION sections).' });
      }
      const dest = join(uploadBvhDir, clean);
      writeFileSync(dest, text);
      try {
        const info = await callSimWorker('inspectBvh', { bvhPath: dest });
        return sendJson(res, 200, { ok: true, source: 'uploaded', name: clean, sizeBytes: buf.byteLength, ...info });
      } catch (err) {
        rmSync(dest, { force: true });
        return sendJson(res, 400, { error: `BVH parse failed: ${err.message}` });
      }
    }

    const bvhInspectMatch = p.match(/^\/api\/bvh\/(bundled|uploaded)\/([^/]+)\/inspect$/);
    if (bvhInspectMatch && method === 'GET') {
      const full = resolveBvhPath(bvhInspectMatch[1], decodeURIComponent(bvhInspectMatch[2]));
      const info = await callSimWorker('inspectBvh', {
        bvhPath: full,
        startSec: u.searchParams.get('startSec') ?? undefined,
        endSec: u.searchParams.get('endSec') ?? undefined,
      });
      return sendJson(res, 200, info);
    }

    const bvhPreviewMatch = p.match(/^\/api\/bvh\/(bundled|uploaded)\/([^/]+)\/preview$/);
    if (bvhPreviewMatch && method === 'GET') {
      const name = decodeURIComponent(bvhPreviewMatch[2]);
      const full = resolveBvhPath(bvhPreviewMatch[1], name);
      const clip = await callSimWorker('recordBvhClip', {
        bvhPath: full,
        startSec: u.searchParams.get('startSec') ?? 0,
        endSec: u.searchParams.get('endSec') ?? undefined,
        label: `BVH · ${name}`,
      });
      return sendJson(res, 200, clip);
    }

    const bvhDelMatch = p.match(/^\/api\/bvh\/uploaded\/([^/]+)$/);
    if (bvhDelMatch && method === 'DELETE') {
      const full = resolveBvhPath('uploaded', decodeURIComponent(bvhDelMatch[1]));
      rmSync(full, { force: true });
      return sendJson(res, 200, { ok: true });
    }

    // Tunables & presets
    if (p === '/api/tunables' && method === 'GET') {
      if (!tunablesCache) tunablesCache = await callSimWorker('listTunables');
      return sendJson(res, 200, tunablesCache);
    }

    if (p === '/api/tunes' && method === 'GET') {
      return sendJson(res, 200, { tunes: listTunes() });
    }

    if (p === '/api/tunes' && method === 'POST') {
      const body = await readJsonBody(req);
      const name = safeName(body.name || 'custom-tune');
      if (!name) return sendJson(res, 400, { error: 'Tune name required' });
      const tunables = body.tunables && typeof body.tunables === 'object' ? body.tunables : {};
      const envelope = {
        format: 'fresnel-dms-tune',
        version: 1,
        name,
        notes: String(body.notes ?? ''),
        savedAt: new Date().toISOString(),
        tunables,
      };
      writeFileSync(join(tunesDir, `${name}.json`), JSON.stringify(envelope, null, 2));
      return sendJson(res, 200, { ok: true, file: `${name}.json`, count: Object.keys(tunables).length });
    }

    const tuneDelMatch = p.match(/^\/api\/tunes\/([^/]+)$/);
    if (tuneDelMatch && method === 'DELETE') {
      const name = safeName(decodeURIComponent(tuneDelMatch[1]).replace(/\.json$/i, ''));
      rmSync(join(tunesDir, `${name}.json`), { force: true });
      return sendJson(res, 200, { ok: true });
    }

    // Jobs
    if (p === '/api/jobs/start' && method === 'POST') {
      const body = await readJsonBody(req);
      const job = startJob(String(body.kind || 'walk'), body.params || {});
      return sendJson(res, 200, job);
    }

    if (p === '/api/jobs/stop' && method === 'POST') {
      if (!activeJob || activeJob.status !== 'running' || !activeJob.proc) {
        return sendJson(res, 400, { error: 'No running job to stop.' });
      }
      activeJob.status = 'stopping';
      activeJob.proc.kill('SIGTERM');
      setTimeout(() => {
        if (activeJob && activeJob.proc) activeJob.proc.kill('SIGKILL');
      }, 2500).unref();
      broadcast('job', publicJobSummary(activeJob));
      return sendJson(res, 200, { ok: true });
    }

    // Runs
    if (p === '/api/runs' && method === 'GET') {
      return sendJson(res, 200, { runs: listRuns() });
    }

    const runMatch = p.match(/^\/api\/runs\/([^/]+)$/);
    if (runMatch) {
      const id = safeName(decodeURIComponent(runMatch[1]));
      const dir = join(runsDir, id);
      if (method === 'GET') {
        const metaPath = join(dir, 'meta.json');
        if (!existsSync(metaPath)) return sendJson(res, 404, { error: 'Run not found' });
        const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
        const hasCkpt = existsSync(join(dir, 'checkpoint.json')) || existsSync(join(dir, 'tuned.json'));
        return sendJson(res, 200, { ...meta, hasCheckpoint: hasCkpt });
      }
      if (method === 'DELETE') {
        if (activeJob && activeJob.id === id && activeJob.status === 'running') {
          return sendJson(res, 400, { error: 'Stop the running job before deleting it.' });
        }
        rmSync(dir, { recursive: true, force: true });
        return sendJson(res, 200, { ok: true });
      }
    }

    const runClipMatch = p.match(/^\/api\/runs\/([^/]+)\/clip\/([^/]+)$/);
    if (runClipMatch && method === 'GET') {
      const id = safeName(decodeURIComponent(runClipMatch[1]));
      const file = basename(decodeURIComponent(runClipMatch[2]));
      const full = join(runsDir, id, 'clips', file);
      if (!existsSync(full)) return sendJson(res, 404, { error: 'Clip not found' });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(readFileSync(full));
      return;
    }

    const runCkptMatch = p.match(/^\/api\/runs\/([^/]+)\/checkpoint$/);
    if (runCkptMatch && method === 'GET') {
      const id = safeName(decodeURIComponent(runCkptMatch[1]));
      const ckpt = join(runsDir, id, 'checkpoint.json');
      const tuned = join(runsDir, id, 'tuned.json');
      const target = existsSync(ckpt) ? ckpt : existsSync(tuned) ? tuned : null;
      if (!target) return sendJson(res, 404, { error: 'No checkpoint for this run' });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${id}.json"`,
      });
      res.end(readFileSync(target));
      return;
    }

    const runPromoteMatch = p.match(/^\/api\/runs\/([^/]+)\/promote$/);
    if (runPromoteMatch && method === 'POST') {
      const id = safeName(decodeURIComponent(runPromoteMatch[1]));
      const metaPath = join(runsDir, id, 'meta.json');
      const ckptPath = join(runsDir, id, 'checkpoint.json');
      if (!existsSync(metaPath) || !existsSync(ckptPath)) {
        return sendJson(res, 404, { error: 'Run checkpoint not found' });
      }
      const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
      const ckpt = JSON.parse(readFileSync(ckptPath, 'utf8'));
      if (!ckpt.weightsB64) return sendJson(res, 400, { error: 'Checkpoint has no weightsB64' });

      const map = {
        walk: { file: 'src/physics/dmsWalkPolicy.ts', sym: 'DEFAULT_WALK_POLICY_B64', hiddenSym: 'WALK_POLICY_DEFAULT_HIDDEN' },
        balance: { file: 'src/physics/dmsBalancePolicy.ts', sym: 'DEFAULT_BALANCE_POLICY_B64', hiddenSym: null },
        getup: { file: 'src/physics/dmsGetUpPolicy.ts', sym: 'DEFAULT_GETUP_POLICY_B64', hiddenSym: null },
      }[meta.kind];
      if (!map) return sendJson(res, 400, { error: `Promotion not supported for kind "${meta.kind}"` });

      const srcPath = resolve(rootDir, map.file);
      const src = readFileSync(srcPath, 'utf8');
      const backupFile = join(backupDir, `${id}-${basename(map.file)}.bak`);
      writeFileSync(backupFile, src);

      const re = new RegExp(`export const ${map.sym} =\\s*(?:\\n\\s*)?'[^']*';`);
      if (!re.test(src)) return sendJson(res, 500, { error: `Could not locate ${map.sym} in ${map.file}` });
      let updated = src.replace(re, `export const ${map.sym} =\n  '${ckpt.weightsB64}';`);
      if (map.hiddenSym && ckpt.hiddenDim !== undefined) {
        updated = updated.replace(
          new RegExp(`export const ${map.hiddenSym} = \\d+;`),
          `export const ${map.hiddenSym} = ${Number(ckpt.hiddenDim)};`,
        );
      }
      if (meta.kind === 'walk' && typeof ckpt.useScaffold === 'boolean') {
        updated = updated.replace(
          /export const DEFAULT_WALK_USE_SCAFFOLD = (?:true|false);/,
          `export const DEFAULT_WALK_USE_SCAFFOLD = ${ckpt.useScaffold};`,
        );
      }
      writeFileSync(srcPath, updated);
      return sendJson(res, 200, {
        ok: true,
        file: map.file,
        symbol: map.sym,
        backup: backupFile,
        note: 'Weights updated in working tree (not committed). Run Rebuild dist/ to test them.',
      });
    }

    // On-demand clip recording & saved clips
    if (p === '/api/clips/saved' && method === 'GET') {
      return sendJson(res, 200, { clips: listSavedClips() });
    }

    const savedClipMatch = p.match(/^\/api\/clips\/saved\/([^/]+)$/);
    if (savedClipMatch) {
      const id = safeName(decodeURIComponent(savedClipMatch[1]).replace(/\.json$/i, ''));
      const full = join(clipsDir, `${id}.json`);
      if (method === 'GET') {
        if (!existsSync(full)) return sendJson(res, 404, { error: 'Clip not found' });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(readFileSync(full));
        return;
      }
      if (method === 'DELETE') {
        rmSync(full, { force: true });
        return sendJson(res, 200, { ok: true });
      }
    }

    if (p === '/api/clips/record-driver' && method === 'POST') {
      const body = await readJsonBody(req);
      const bvhName = body.bvhName || 'cmu-02_01-walk.bvh';
      const bvhPath = resolveBvhPath(body.bvhSource === 'uploaded' ? 'uploaded' : 'bundled', bvhName);
      const clip = await callSimWorker('recordDriverClip', {
        bvhPath,
        startSec: body.startSec ?? (bvhName === 'cmu-02_01-walk.bvh' ? 0.3 : 0),
        endSec: body.endSec ?? (bvhName === 'cmu-02_01-walk.bvh' ? 1.4 : undefined),
        duration: Number(body.duration ?? 10),
        pinWeight: Number(body.pinWeight ?? 0.85),
        strength: Number(body.strength ?? 1.75),
        speedScale: Number(body.speedScale ?? 1.0),
        injury: Number(body.injury ?? 0),
        fatigue: Number(body.fatigue ?? 0),
        surfaceDrag: Number(body.surfaceDrag ?? 0),
        impact: String(body.impact || 'none'),
        impactAt: Number(body.impactAt ?? 2.2),
        label: body.label || `Game Driver · ${bvhName}${body.impact && body.impact !== 'none' ? ' + ' + body.impact : ''}`,
      });
      if (body.save !== false) {
        const id = runIdNow('game-clip');
        writeFileSync(join(clipsDir, `${id}.json`), JSON.stringify(clip));
        clip.savedId = id;
      }
      return sendJson(res, 200, clip);
    }

    if (p === '/api/clips/record-walk' && method === 'POST') {
      const body = await readJsonBody(req);
      let weightsB64 = null;
      let hiddenDim = Number(body.hiddenDim ?? 24);
      if (body.runId) {
        const ckptPath = join(runsDir, safeName(body.runId), 'checkpoint.json');
        if (existsSync(ckptPath)) {
          const ckpt = JSON.parse(readFileSync(ckptPath, 'utf8'));
          weightsB64 = ckpt.weightsB64;
          hiddenDim = Number(ckpt.hiddenDim ?? hiddenDim);
        }
      }
      const bvhPath = resolveBvhPath(body.bvhSource === 'uploaded' ? 'uploaded' : 'bundled', body.bvhName || 'cmu-02_01-walk.bvh');
      const clip = await callSimWorker('recordWalkClip', {
        bvhPath,
        startSec: Number(body.startSec ?? 0.3),
        endSec: Number(body.endSec ?? 1.4),
        weightsB64,
        hiddenDim,
        maxSec: Number(body.maxSec ?? 8),
        startPhase: Number(body.startPhase ?? 0),
        zeroResidual: !!body.zeroResidual,
        useScaffold: body.useScaffold,
        label: body.label || (body.zeroResidual ? 'Pure BVH (no NN)' : body.runId ? `${body.runId} (p=${body.startPhase ?? 0})` : 'Default Neural Walk vs CMU 02_01'),
      });
      if (body.save !== false) {
        const id = runIdNow('walk-clip');
        writeFileSync(join(clipsDir, `${id}.json`), JSON.stringify(clip));
        clip.savedId = id;
      }
      return sendJson(res, 200, clip);
    }

    if (p === '/api/clips/record-scenario' && method === 'POST') {
      const body = await readJsonBody(req);
      const clip = await callSimWorker('recordScenarioClip', {
        scenarioId: String(body.scenarioId || 'shove'),
        seed: Number(body.seed ?? 1),
        tune: body.tune || null,
        seconds: body.seconds ? Number(body.seconds) : null,
        label: body.label || null,
      });
      if (body.save !== false) {
        const id = runIdNow(clip.summary.scenarioId);
        writeFileSync(join(clipsDir, `${id}.json`), JSON.stringify(clip));
        clip.savedId = id;
      }
      return sendJson(res, 200, clip);
    }

    // Evaluations
    if (p === '/api/eval/history' && method === 'GET') {
      return sendJson(res, 200, { evals: listEvalHistory() });
    }

    if ((p === '/api/eval/batch' || p === '/api/eval/realism') && method === 'POST') {
      if (!req.headers['content-type']?.startsWith('application/json'))
        return sendJson(res, 415, { error: 'Send evaluation parameters as JSON.' });
      const kind = p.endsWith('batch') ? 'batch' : 'realism';
      const params = normalizeEvalParams(await readJsonBody(req), kind);
      if (evalOnly && params.seconds > 60)
        return sendJson(res, 400, { error: 'Preview scenarios run for up to 60 seconds.' });
      if (evaluating) return sendJson(res, 409, { error: 'An evaluation is already running.' });
      evaluating = true;
      try {
        const result = await callSimWorker(kind === 'batch' ? 'runBatchEval' : 'runRealismEval', params);
        const id = runIdNow(kind);
        writeFileSync(join(evalDir, `${id}.json`), JSON.stringify({ kind, ...result }, null, 2));
        return sendJson(res, 200, { id, kind, ...result });
      } finally {
        evaluating = false;
      }
    }

    // Static assets
    let filePath = p === '/' ? join(publicDir, 'index.html') : join(publicDir, p.replace(/^\/+/, ''));
    filePath = resolve(filePath);
    if (!filePath.startsWith(publicDir + '/') || !existsSync(filePath) || statSync(filePath).isDirectory()) {
      return sendJson(res, 404, { error: 'Not found' });
    }
    const mime = MIME[extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-cache' });
    res.end(readFileSync(filePath));
  } catch (err) {
    console.error('[dms-workbench]', err);
    if (!res.headersSent) sendJson(res, 500, { error: err.message || 'Internal error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`DMS Workbench listening on http://${HOST}:${PORT}`);
  console.log(`Tailnet URL: ${PUBLIC_URL}`);
});
