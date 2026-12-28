/** Where things are on the quay, m. */
export const QUAY = 1.2;
export const POLES = [-26, 0, 26], POLE_Z = -10.5;
export const POSTS = [-13, -4.5, 4.5, 13], POST_Z = -4.2, POST_TOP = 4.7;
export const BOLLARDS: readonly (readonly [number, number])[] = [[-9.6, -0.34], [-3.2, -0.34], [3.4, -0.34]];
/** Where lines are made fast on the boat, in its own frame. */
export const CLEATS = { bow: [3.75, 1.17, -0.39], stern: [-3.8, 0.94, -1.12], mast: [0.4, 5.1, 0] } as const;
export const DAVIT = { x: 10.5, y: QUAY + 3.6, z: 1.62 };
export const TRACTOR = { size: [2.4, 0.9, 1.3], hitch: [-1.25, -0.2, 0] } as const;
export const CRATE = { size: [1.3, 1.1, 1.3], ring: [0.67, -0.1, 0] } as const;
