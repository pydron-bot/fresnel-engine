import { ActionInput, EngineLoop, EventBus, SeededRandom } from 'fresnel-engine';
import {
  ARCADE_SEDAN,
  createVehicleState,
  forwardSpeed,
  stepVehicle,
  vehicleSpeed,
} from 'fresnel-engine/vehicles';
import { PlayerHealth, blastDamage, npcShotDamage } from 'fresnel-engine/combat';

/** Move two metres per second. Synthetic frame timestamps let the example run without an animation loop. */
export function fixedTime() {
  let metres = 0;
  const frames: number[] = [];
  const loop = new EngineLoop({
    fixedStep: 1 / 60,
    onFixedUpdate: (dt) => {
      metres += 2 * dt;
    },
    onRender: () => frames.push(metres),
  });
  for (const timeMs of [0, 17, 34, 51]) loop.step(timeMs);
  if (Math.abs(metres - 0.1) > 0.00001) throw Error('Expected three physics ticks.');
  return frames;
}

/** A held key lasts until release. Consume a pressed action once, even when several frames pass. */
export function keyboardActions() {
  const input = new ActionInput(
    {
      holds: ['boost'],
      presses: ['jump'],
      keyboard: {
        up: ['KeyW'],
        down: ['KeyS'],
        left: ['KeyA'],
        right: ['KeyD'],
        bindings: [
          { codes: ['ShiftLeft'], hold: 'boost' },
          { codes: ['Space'], press: 'jump' },
        ],
      },
      vehicle: { boost: 'boost' },
    },
    window,
  );
  try {
    for (const code of ['KeyW', 'ShiftLeft', 'Space'])
      window.dispatchEvent(new KeyboardEvent('keydown', { code }));
    const drive = input.readVehicle();
    const jumps = [input.consumeOnce('jump'), input.consumeOnce('jump')];
    if (!drive.boost || drive.throttle !== 1 || !jumps[0] || jumps[1]) throw Error('Unexpected action state');
    return { drive, jumps };
  } finally {
    input.dispose();
  }
}

/** Accelerate for one second, then turn right for half a second. Obstacles require a separate collision step. */
export function corner() {
  const state = createVehicleState(0, 0, Math.PI);
  const controls = { throttle: 1, steer: 0, handbrake: false };
  for (let tick = 0; tick < 90; tick++) {
    controls.steer = tick < 60 ? 0 : 0.5;
    stepVehicle(state, controls, ARCADE_SEDAN, 1 / 60);
  }
  const speed = vehicleSpeed(state);
  if (!(speed > 0 && Math.abs(state.x) > 0 && state.z < 0)) throw Error('The car missed the corner');
  return { x: state.x, z: state.z, speed, forward: forwardSpeed(state) };
}

/** Send a repeatable score event and release the subscription before the next round. */
export function points() {
  const events = new EventBus<{ bonus: number }>();
  let score = 0;
  const stop = events.on('bonus', (n) => {
    score += n;
  });
  const rng = new SeededRandom(42);
  events.emit('bonus', Math.floor(rng.range(10, 20)));
  stop();
  events.emit('bonus', 100);
  if (score >= 100) throw Error('Listener remained active');
  return { score, subscriptions: events.listenerCount() };
}

/** Apply distance falloff and recover some health. A game supplies the impact distance. */
export function recover() {
  const health = new PlayerHealth();
  const damage = blastDamage(5, 10, 40);
  health.hurt(damage);
  const injured = health.share;
  health.heal(10);
  return { damage, injured, after: health.share, rangeExample: npcShotDamage(30) };
}
