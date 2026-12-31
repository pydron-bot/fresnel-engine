import { summarizePerfRecording } from '../../../src/webgpu/core/perfRecording';
import { element, type Example } from './panel';

const recording: Example = ({ range, view, say, watch }) => {
  const duration = range('Slow interval (ms)', 16, 320, 1, 75);
  const count = range('Slow frames', 1, 6, 1, 1);
  watch(() => {
    let atMs = 0;
    const frames = Array.from({ length: 60 }, (_, frame) => {
      const intervalMs = frame % 10 === 5 && frame < 10 * count() ? duration() : 16;
      atMs += intervalMs;
      return {
        frame,
        atMs,
        intervalMs,
        mainMs: 0,
        compileMs: 0,
        uploadMs: 0,
        pipelines: 0,
        nodeBuilds: 0,
        textures: 0,
        buffers: 0,
      };
    });
    const report = summarizePerfRecording({ frames, compiles: [], memory: [], downloads: [] });
    const chart = element('div');
    chart.className = 'intervals';
    chart.setAttribute('aria-hidden', 'true');
    for (const frame of frames) {
      const bar = element('i');
      bar.style.height = (frame.intervalMs / Math.max(100, duration())) * 100 + '%';
      if (frame.intervalMs >= 50) bar.className = 'slow';
      chart.append(bar);
    }
    view.replaceChildren(chart);
    say(
      'Median ' +
        report.medianMs +
        ' ms · p95 ' +
        report.p95Ms +
        ' ms · peak ' +
        report.maxMs +
        ' ms · ' +
        report.stallsOver50 +
        ' at 50 ms or more',
    );
  });
};
export default recording;
