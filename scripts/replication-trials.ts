import assert from 'node:assert/strict';
import { runReplicationTrial } from '../src/experimental/replicationTrial';

const reference = runReplicationTrial({ replicaHistory: 1 });
const current = runReplicationTrial();
const longDelay = runReplicationTrial({ seed: 2026, latencyMs: 180, jitterMs: 120, loss: 0.2, duplicate: 0.15 });
const blackout = runReplicationTrial({ loss: 1 });
console.log(JSON.stringify({ reference, current, longDelay, blackout }, null, 2));
for (const run of [reference, current, longDelay, blackout]) {
  assert(run.converged);
  assert(run.stale >= 2);
  assert(run.recoveryMs !== null);
  assert(run.maxRetainedSnapshots <= 40);
}
assert(current.bytes < reference.bytes);
assert(current.rebased > 0 && current.duplicates > 0 && current.reordered > 0 && current.ackDrops > 0);
assert.deepEqual(current, runReplicationTrial());
