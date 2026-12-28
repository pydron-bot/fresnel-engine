import { parentPort } from 'node:worker_threads';
import { makeRoad } from './road';
import { buildPiece, LEVELS } from './piece';
const road = makeRoad();
parentPort!.on('message', (m: { ticket: number; piece: number; level: number; data: ArrayBuffer | null }) => {
  const t = performance.now(), data = m.data ?? new ArrayBuffer(LEVELS[m.level].bytes);
  buildPiece(road, m.piece, m.level, data);
  parentPort!.postMessage({ ticket: m.ticket, data, ms: performance.now() - t }, [data]);
});
parentPort!.postMessage({ ready: true });
