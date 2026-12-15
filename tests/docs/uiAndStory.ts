/**
 * Compiled documentation snippets — UI Kit, HUD Screens & Story State Machines (`docs/GUIDE.md` §13.8–§13.9).
 * Typechecked by `npm run typecheck` and `tests/docsSnippets.test.ts`.
 */
import {
  MenuStack,
  TitleScreenShell,
  PauseOverlayShell,
  WantedHudModel,
  LifeCycleStateMachine,
  ColdOpenMachine,
  storyArcRings,
  nextStoryJobInArc,
  type StoryJobDef,
  type LifeCycleSpawns,
} from 'fresnel-engine';

/** §13.8 — UI Kit: `MenuStack`, title/pause shells, and `WantedHudModel` (`core`). */
export function snippetUiKit(container: HTMLElement) {
  const stack = new MenuStack();
  const title = new TitleScreenShell(container, {
    wordmark: 'CURBSIDE',
    tagline: 'WebGPU Edition',
    buttons: [
      { id: 'play', label: 'PLAY', primary: true, onActivate: () => stack.pop() },
      { id: 'options', label: 'OPTIONS', onActivate: () => {} },
    ],
  });
  const pause = new PauseOverlayShell(container, {
    title: 'PAUSED',
    buttons: [{ id: 'resume', label: 'RESUME', primary: true, onActivate: () => stack.pop() }],
    onResume: () => stack.pop(),
  });
  stack.push(title);

  const wanted = new WantedHudModel();
  wanted.onEvent({ type: 'wanted', level: 2, prev: 1, reason: 'other' });
  return { stack, title, pause, wanted };
}

/** §13.9 — Story state machines: WASTED/BUSTED lifecycle, cold open & job arc (`core`). */
export function snippetStoryStateMachine() {
  const spawns: LifeCycleSpawns = {
    hospitalSteps: { x: 10, z: -20, heading: 0 },
    policeSteps: { x: -40, z: 30, heading: Math.PI },
    safeHouse: { x: 0, z: 0, heading: 0 },
  };
  const life = new LifeCycleStateMachine(spawns);
  life.triggerWasted();
  const respawnEvent = life.step(3.1);

  const coldOpen = new ColdOpenMachine();
  coldOpen.start();
  const coldStep = coldOpen.step(2.5, false);

  const jobs: StoryJobDef[] = [
    { id: 'j1', title: 'Wrong Stop', arc: 'main', reward: 250, stepCount: 2 },
    { id: 'j2', title: 'Neon Run', arc: 'night', reward: 400, stepCount: 3 },
  ];
  const nightActive = storyArcRings('night', 22.0);
  const nextMain = nextStoryJobInArc(jobs, 'main', [], 0);

  return { respawnEvent, coldStep, nightActive, nextMain };
}
