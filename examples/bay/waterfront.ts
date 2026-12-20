import { MathUtils, Vector3 } from 'three/webgpu';

export const views = ['coupe', 'market', 'marina', 'beacon', 'facades', 'sundown', 'cove', 'moon'] as const;
export type WaterfrontView = (typeof views)[number];
type CarPose = { readonly x: number; readonly z: number; readonly yaw: number };

const settings = {
  coupe: { title: 'Coupé', yaw: -2.19, pitch: -0.24, distance: 5.1, width: 6.05, hour: 16.6, rain: 0 },
  market: { title: 'Market', yaw: -2.56, pitch: 0.1, distance: 14.2, width: 12.8, hour: 18.85, rain: 0.36 },
  marina: { title: 'Marina', yaw: -0.32, pitch: 0.11, distance: 10.25, width: 8.6, hour: 17.4, rain: 0 },
  facades: { title: 'Façades', yaw: -3.66, pitch: 0.1, distance: 5.1, width: 5.5, hour: 19.05, rain: 0.08 },
  sundown: { title: 'Sundown', yaw: -0.46, pitch: 0.039, distance: 14.4, width: 7.65, hour: 18.55, rain: 0 },
  moon: { title: 'Moonrise', yaw: 0.054, pitch: 0.117, distance: 12.3, width: 8.5, hour: 22.6, rain: 0 },
  cove: { title: 'Salt garden', yaw: 0.18, pitch: -0.105, distance: 10.6, width: 10.3, hour: 15.5, rain: 0 },
  beacon: { title: 'Beacon', yaw: -0.7, pitch: 0.14, distance: 17.8, width: 10.4, hour: 19.1, rain: 0.08 },
};
export function waterfrontView(id: WaterfrontView, car: CarPose) {
  const preset = settings[id];
  const target = new Vector3();
  let yaw = preset.yaw,
    pitch = preset.pitch;
  if (id === 'coupe') yaw += car.yaw - Math.PI / 2;
  if (id === 'market') target.set(-9.5, 4.25, 7.1);
  if (id === 'marina') target.set(-9, 3.1, -22);
  if (id === 'facades') target.set(21.3, 5.05, 6.85);
  if (id === 'sundown') target.set(-7.45, 2.6, -23);
  if (id === 'moon') target.set(-6.9, 2.25, -22);
  if (id === 'cove') target.set(-48, 2.25, -26);
  if (id === 'beacon') target.set(-20, 6, -17);
  const index = views.indexOf(id);
  return {
    ...preset,
    id,
    index,
    target,
    orbit(dx: number, dy: number) {
      yaw += dx;
      if (id === 'facades') yaw = MathUtils.clamp(yaw, -4.12, -2.15);
      if (id === 'market') yaw = MathUtils.clamp(yaw, -3.85, -2.11);
      pitch = MathUtils.clamp(pitch + dy, -0.96, 0.31);
    },
    position(out: Vector3, aspect: number) {
      if (id === 'coupe') target.set(car.x, 0.66, car.z);
      // 60 degree vertical field of view. Back up in portrait so bow, stern and wheels fit.
      const radius =
        id === 'sundown'
          ? preset.distance
          : Math.max(preset.distance, (0.866 * preset.width) / Math.max(0.32, aspect));
      let angle = Math.min(pitch, Math.asin(Math.min(1, (target.y - 0.38) / radius)));
      // At the parking strip rise above the awnings as the camera turns landward.
      // A level orbit at this distance would pass through the shopfronts.
      if (id === 'coupe' && target.z > 3 && target.z < 5.4 && Math.abs(target.x) < 26 && Math.cos(yaw) > 0) {
        const limit = Math.max(1.1, 5.5 - target.z);
        const toward = Math.cos(yaw) * radius;
        if (toward > limit) angle = Math.min(angle, -Math.acos(limit / toward));
      }
      const distance = radius * Math.cos(angle);
      out.set(
        target.x - distance * Math.sin(yaw),
        target.y - radius * Math.sin(angle),
        target.z + distance * Math.cos(yaw),
      );
    },
  };
}
