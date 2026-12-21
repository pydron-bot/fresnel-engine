import { sampleSound } from '../../../src/experimental/directorSound';
import { sampleSequence } from '../../../src/experimental/directorSequence';
import type { DirectorGoal, DirectorMission, DirectorProject } from '../../../src/experimental/director';
export const goal = (x: number, z: number, label = 'Reach the marker'): DirectorGoal => ({
  x,
  z,
  label,
  radius: 12,
  kind: 'reach',
  hold: 0,
});
export const fresh = (id: string, x: number, z: number): DirectorMission => ({
  id,
  title: 'New mission',
  reward: 250,
  seconds: 0,
  failOnWreck: false,
  goals: [goal(x, z)],
});
export function example(): DirectorProject {
  return {
    version: 1,
    title: 'Dead Air',
    missions: [
      {
        ...fresh('deck', 0, 0),
        title: 'Saltwater Hardware',
        seconds: 120,
        sound: sampleSound(),
        sequence: sampleSequence(2, -22),
        story: [
          {
            speaker: 'Maren “Static” Cole',
            line: 'Dead air across Test Lake. Can you read me past the fog?',
            choices: [
              { text: 'Keep the mic hot.', next: 1 },
              { text: 'Give me the shortcut.', next: 2 },
            ],
          },
          {
            speaker: 'Maren',
            line: 'Good ears. Cross Main Street and pick up my deck by the lake.',
            choices: [{ text: 'I’m rolling', next: null }],
          },
          {
            speaker: 'Maren',
            line: 'Straight to the deck, then. If it takes a swim, we’re back to whistling into cans.',
            choices: [{ text: 'Skip the signal check', next: null, start: 1 }],
          },
        ],
        failOnWreck: true,
        goals: [
          { ...goal(0, 6, 'Cross Main Street'), kind: 'drive' },
          { ...goal(75, 6, 'Collect the broadcast deck'), kind: 'stop', hold: 2 },
        ],
      },
      {
        ...fresh('diner', 0, 0),
        requires: ['deck'],
        title: 'Neon Pickup',
        reward: 400,
        seconds: 150,
        story: [
          {
            speaker: 'Maren',
            line: 'Transmitter’s taped behind the jukebox. Hot tubes, cold coffee, fast exit.',
            choices: [{ text: 'On it.', next: null }],
          },
        ],
        goals: [
          goal(0, -75, 'Find the diner road'),
          { ...goal(-75, -150, 'Park for the transmitter'), kind: 'stop', hold: 2 },
        ],
      },
      {
        ...fresh('signal', 0, 0),
        requires: ['diner', 'deck'],
        title: 'First Frequency',
        reward: 700,
        seconds: 180,
        story: [
          {
            speaker: 'Maren',
            line: 'Plug it in. Test Lake’s about to get its voice back.',
            choices: [{ text: 'Go live', next: null }],
          },
        ],
        goals: [
          { ...goal(-150, 0, 'Reach the relay'), kind: 'drive' },
          { ...goal(-150, -75, 'Hold a clear signal'), kind: 'escape', hold: 5 },
        ],
      },
    ],
  };
}
