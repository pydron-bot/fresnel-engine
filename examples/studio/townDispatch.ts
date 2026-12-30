import type { ActiveMissionSnapshot, DialogueLine, StartAction } from '../curbside-city/missions';

export interface TownDispatch {
  getActiveJob(): ActiveMissionSnapshot | null;
  triggerPayphoneJob(id: string): boolean;
  setHeat(stars: number): void;
  simulateCrossingWanted(stars: number): void;
  applyArchetypeVehicle(id: string): void;
  act?(action: StartAction): void;
}

// A custom town runs inside Curbside. Use its simulation clock, including pauses, and its own
// briefing for retries. Supply the author's choice of vehicle for ordinary, untagged steps.
export function dispatcher(game: TownDispatch) {
  let job = '',
    index = -1,
    elapsed = 0,
    expired = false;
  let queue: DialogueLine[] = [];
  let remaining = 0;
  function emit(actions: StartAction[]) {
    for (const action of actions) {
      if (action.do === 'say' && action.lines) queue.push(...action.lines);
      else if (action.do === 'wanted' && action.stars !== undefined) {
        const stars = Math.max(0, Math.min(5, action.stars));
        if (stars) game.simulateCrossingWanted(stars);
        else game.setHeat(0);
      } else game.act?.(action);
    }
  }
  function update() {
    const snap = game.getActiveJob();
    if (!snap) {
      elapsed = 0;
      job = '';
      index = -1;
      queue = [];
      remaining = 0;
      return '';
    }
    const step = snap.job.steps[snap.stepIdx];
    const changed = job !== snap.job.id || index !== snap.stepIdx || elapsed > snap.timer;
    if (changed) {
      if (job !== snap.job.id || index >= snap.stepIdx) {
        queue = [];
        remaining = 0;
      }
      job = snap.job.id;
      index = snap.stepIdx;
      expired = false;
      elapsed = 0;
      if (!step.tag && step.archetype && (step.kind === 'enter' || step.kind === 'deliver'))
        game.applyArchetypeVehicle(step.archetype);
      emit(step.start ?? []);
    }
    const dt = snap.timer - elapsed;
    elapsed = snap.timer;
    if (step.timer && step.timer > 0 && elapsed >= step.timer) {
      if (!expired) expired = game.triggerPayphoneJob(job);
      return step.timeout || 'Time is up · Take the call to retry';
    }
    if (queue.length) {
      if (!remaining) remaining = 4;
      remaining = Math.max(0, remaining - dt);
      if (!remaining) queue.shift();
    }
    const message = queue[0];
    return [
      step.timer && step.timer > 0 ? Math.ceil(step.timer - elapsed) + ' s' : '',
      message ? message.who + ' · ' + message.text : '',
    ]
      .filter(Boolean)
      .join('   ');
  }
  return Object.assign(update, { emit });
}
