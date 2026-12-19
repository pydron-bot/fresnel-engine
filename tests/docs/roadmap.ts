import {
  box,
  SceneHistory,
  SceneRuntime,
  SceneReplicator,
  SceneDeltaReplica,
  exportProject,
  importProject,
  applyMaterialPreset,
} from 'fresnel-engine/experimental';
import { ARCADE_SEDAN, runVehicleReplay } from 'fresnel-engine/vehicles';

export function authorAndPlay() {
  const history = new SceneHistory({ version: 1, nodes: [box('crate')] });
  history.edit((scene) => {
    scene.nodes[0].collider = { size: [1, 1, 1], offset: [0, 0, 0] };
    applyMaterialPreset(scene, new Set(['crate']), {
      format: 'fresnel-material-v1',
      id: 'Brick',
      surface: { color: '#d26042', roughness: 0.7, metalness: 0, map: { pattern: 'bricks' } },
    });
  });
  const text = exportProject({ scene: history.read(), models: new Map() });
  const sim = new SceneRuntime(importProject(text).scene);
  try {
    sim.keys.add('KeyW');
    for (let i = 0; i < 60; i++) sim.step();
    return { text, ticks: sim.ticks, z: sim.player.z };
  } finally {
    sim.dispose();
  }
}

export function synchronize() {
  const sender = new SceneReplicator({ session: 'lobby' });
  const receiver = new SceneDeltaReplica('lobby');
  const scene = importProject(authorAndPlay().text).scene;
  const packet = sender.buildPacket('visitor', 0, scene);
  const result = receiver.receive(packet.payload);
  if (result.applied && result.ack) sender.ack('visitor', result.ack);
  return receiver.read();
}

export function drive(displayHz: number) {
  return runVehicleReplay({
    spec: ARCADE_SEDAN,
    displayHz,
    durationSeconds: 2,
    wetGrip: 0.6,
    initialWeather: { tick: 1, seed: 1234, rain: 0.7, wetness: 0.8 },
    controlsAt: () => ({ throttle: 1, steer: 0.15, handbrake: false }),
  });
}
