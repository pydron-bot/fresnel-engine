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
        failOnWreck: true,
        goals: [
          { ...goal(0, 6, 'Cross Main Street'), kind: 'drive' },
          { ...goal(75, 6, 'Collect the broadcast deck'), kind: 'stop', hold: 2 },
        ],
      },
    ],
  };
}
