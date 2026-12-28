/** Which way is down in the picture, from the phone's sensors: x to the right, y up, z towards the viewer. */
export function downOnScreen(beta: number, gamma: number, screenAngle: number): [number, number, number] {
  const b = (beta * Math.PI) / 180, g = (gamma * Math.PI) / 180, a = (screenAngle * Math.PI) / 180;
  const x = Math.cos(b) * Math.sin(g), y = -Math.sin(b);
  return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), -Math.cos(b) * Math.cos(g)];
}

/** How far the phone leans to the right and back towards the viewer (radians). */
export function lean([x, y, z]: readonly [number, number, number]): { side: number; back: number } {
  return { side: Math.asin(Math.max(-1, Math.min(1, x))), back: Math.atan2(-y, -z) };
}

const MOST = (28 * Math.PI) / 180;
const hold = (v: number) => Math.max(-MOST, Math.min(MOST, v));

/** The tank's tilt for a lean away from the pose the phone was held in at the start, as seen from the camera. */
export function tankTilt(now: { side: number; back: number }, level: { side: number; back: number }, camYaw: number): { x: number; z: number } {
  const side = now.side - level.side;
  const back = Math.atan2(Math.sin(now.back - level.back), Math.cos(now.back - level.back));
  return { x: hold(side * Math.cos(camYaw) + back * Math.sin(camYaw)), z: hold(back * Math.cos(camYaw) - side * Math.sin(camYaw)) };
}
