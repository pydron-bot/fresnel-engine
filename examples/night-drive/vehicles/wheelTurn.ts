/**
 * How far the steering wheel in the cabin turns, for `rotation.z`. `steer` is + to the right. The driver looks along +Z
 * with +X on the left, so a turn to the right (clockwise for the driver) is a positive one here.
 */
export const wheelTurn = (steer: number): number => steer * 1.4;
