import { describe, expect, it } from 'vitest';
import {
  PERF_RECORDING_FORMAT,
  PerfRecorder,
  parsePerfRecording,
  summarizePerfRecording,
} from '../src/webgpu/core/perfRecording';

describe('perfRecording', () => {
  it('records frame parts, computes summary stats, and round-trips JSON cleanly', () => {
    const rec = new PerfRecorder({
      backend: 'WebGL 2',
      tier: 'phone',
      memoryIntervalMs: 50,
      memoryStats: () => ({ geometries: 120, textures: 28 }),
    });
    rec.start();
    rec.pushFrame({ atMs: 16, frame: 0, intervalMs: 16.5, mainMs: 8.2, compileMs: 0, uploadMs: 1.1, pipelines: 0, nodeBuilds: 0, textures: 1, buffers: 0 });
    rec.pushFrame({ atMs: 80, frame: 1, intervalMs: 64.0, mainMs: 10.0, compileMs: 52.0, uploadMs: 0.4, pipelines: 2, nodeBuilds: 1, textures: 0, buffers: 1 });
    rec.pushFrame({ atMs: 360, frame: 2, intervalMs: 280.0, mainMs: 12.0, compileMs: 0, uploadMs: 4.5, pipelines: 0, nodeBuilds: 0, textures: 3, buffers: 2 });
    const out = rec.stop();
    expect(out.format).toBe(PERF_RECORDING_FORMAT);
    expect(out.summary.frameCount).toBe(3);
    expect(out.summary.stallsOver50).toBe(2);
    expect(out.summary.stallsOver250).toBe(1);
    expect(out.summary.maxMs).toBe(280);
    expect(out.summary.totalUploadMs).toBe(6);
    expect(out.memory.some((m) => m.geometries === 120 && m.textures === 28)).toBe(true);

    const parsed = parsePerfRecording(JSON.stringify(out));
    expect(parsed.backend).toBe('WebGL 2');
    expect(parsed.summary).toEqual(out.summary);
  });

  it('rejects malformed recording JSON clearly', () => {
    expect(() => parsePerfRecording('{"format":"wrong"}')).toThrow(/Unsupported recording format/);
    expect(() => parsePerfRecording(JSON.stringify({ format: PERF_RECORDING_FORMAT }))).toThrow(/missing required timeline arrays/);
  });

  it('summarizes empty recordings safely', () => {
    const s = summarizePerfRecording({ frames: [], compiles: [], memory: [], downloads: [] });
    expect(s.frameCount).toBe(0);
    expect(s.medianMs).toBe(0);
    expect(s.peakHeapMB).toBeNull();
  });
});
