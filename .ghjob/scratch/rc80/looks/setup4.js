return await page.evaluate(() => {
  const w = W, d = curbsideDemo;
  w.fog = (a) => { const h = d.events.world.hooks; w.ownFog ??= h.fog; h.fog = () => {}; w.ownFog(a); };
  /** The nearest car that comes toward an open road; the camera `dist` m in front, as a driver in the lane beside it. */
  w.facing = async (dist, side, h) => {
    const { agents } = d.traffic, here = (w.home ??= d.car.position.toArray());
    const cars = agents.filter((a) => a.occupied && !a.parked && !a.wrecked && !a.away && !a.lightsOut && a.archetype !== 'motorbike' && a !== w.not).sort((a, b) => Math.hypot(a.x - here[0], a.z - here[2]) - Math.hypot(b.x - here[0], b.z - here[2]));
    const P = (a) => a.sim ?? a, Y = (p) => p.yaw ?? p.heading;
    const open = (a) => { const p = P(a), s = Math.sin(Y(p)), c = Math.cos(Y(p)); for (let m = 3; m <= dist + 3; m += 2) { const x = p.x + s * m + c * side * m / dist, z = p.z + c * m - s * side * m / dist; if (agents.some((b) => b !== a && Math.hypot(b.x - x, b.z - z) < 2.6)) return false; } return true; };
    const a = (w.car = cars.find(open) ?? cars[0]);
    d.teleport(a.x + 9, a.z + 9, 0); d.setCameraMode('chase'); await F(3);
    w.cam = () => { const p = P(a), s = Math.sin(Y(p)), c = Math.cos(Y(p)), x = p.x + s * dist + c * side, z = p.z + c * dist - s * side; return [x, h, z, x - s * 20, h - 0.6, z - c * 20]; };
    return [a.x, a.z, a.archetype];
  };
  return 1;
});
