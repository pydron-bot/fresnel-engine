/** Out of the south-west all night: the direction it blows toward, degrees from +x to +z. */
export const WIND_ANGLE = -38;
const a = (WIND_ANGLE * Math.PI) / 180;
export const WIND = { x: Math.cos(a), z: Math.sin(a) };
