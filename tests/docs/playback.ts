import { GhostTrack, MobileDetailBudget, runReplicationTrial } from 'fresnel-engine/experimental';
import { CrowdImpact } from 'fresnel-engine/characters';

export function samplePlayback() {
  const saved = new GhostTrack();
  saved.record(0, 0, 0, Math.PI - 0.1);
  saved.record(0.2, 1, 3, -Math.PI + 0.1);
  const playback = GhostTrack.read(saved.toJSON());
  const pose = { x: 0, z: 0, yaw: 0 };
  if (!playback.sample(0.1, pose)) throw Error('No pose at 100 ms');
  const budget = new MobileDetailBudget([180, 120, 84]);
  for (let i = 0; i < 180; i++) budget.sample(30);
  const impact = new CrowdImpact(() => 0);
  const trial = runReplicationTrial({ latencyMs: 85, jitterMs: 50, loss: 0.12 });
  return { pose, detail: budget.current, active: impact.active, converged: trial.converged };
}
