/** Runs in the page: put the car on the road to `to`, `from` m before its cut, and keep it in its lane from there. */
export function driveTo({ to, from, mend }) {
  const log = window.__travel;
  const at = (road, d) => {
    const { xs, zs, ds } = road;
    for (let k = 0; k + 1 < xs.length; k++) {
      if (d > ds[k + 1] && k + 2 < xs.length) continue;
      const len = ds[k + 1] - ds[k];
      const f = (d - ds[k]) / len;
      return { x: xs[k] + (xs[k + 1] - xs[k]) * f, z: zs[k] + (zs[k + 1] - zs[k]) * f, ox: (xs[k] - xs[k + 1]) / len, oz: (zs[k] - zs[k + 1]) / len };
    }
    return null;
  };
  // A collision can put the car closer to another exit. Only project onto
  // the selected road, and onto its reverse after a successful crossing.
  const origin = window.curbsidePage.map;
  const here = () => {
    const demo = window.curbsideDemo;
    const p = demo.playerPhys;
    const map = window.curbsidePage.map;
    const exit = demo.crossing === start && map === origin ? goal : map === goal ? origin : null;
    if (!exit) return null;
    let best = null;
    for (const road of demo.crossing.roads) {
      if (road.to !== exit) continue;
      for (let k = 0; k + 1 < road.xs.length && road.ds[k] < 500; k++) {
        const ax = road.xs[k], az = road.zs[k], sx = road.xs[k + 1] - ax, sz = road.zs[k + 1] - az;
        const len = Math.hypot(sx, sz) || 1;
        const f = Math.max(0, Math.min(1, ((p.x - ax) * sx + (p.z - az) * sz) / (len * len)));
        const off = Math.hypot(ax + sx * f - p.x, az + sz * f - p.z);
        if (!best || off < best.off) best = { road, off, x: ax + sx * f, z: az + sz * f, ox: -sx / len, oz: -sz / len };
      }
    }
    return best;
  };
  const demo = window.curbsideDemo;
  const road = demo.crossing.roads.find((r) => r.to === to);
  if (!road) return false;
  const p = at(road, Math.min(from, road.ds[road.ds.length - 1] - 12));
  // Its lane: on the right.
  const lane = 3.2;
  demo.teleport(p.x - p.oz * lane, p.z + p.ox * lane, Math.atan2(p.ox, p.oz));
  const start = demo.crossing;
  const goal = to;
  let lastOnRoad = p;
  log.jump = 0;
  log.caughtUp = false;
  log.trace = [];
  log.hits = [];
  log.drive = (t) => {
    const d = window.curbsideDemo;
    const q = d?.playerPhys;
    const projection = q && d.crossing ? here() : null;
    if (q && log.trace.length < 20000) log.trace.push([Math.round(t), window.curbsidePage.map, d.crossing?.phase, d.onFoot, +q.x.toFixed(2), +q.z.toFixed(2), +(q.y ?? 0).toFixed(2), +q.heading.toFixed(3), +Math.hypot(q.vx, q.vz).toFixed(1), projection?.off.toFixed(1)]);
    if (q && d.carHealth !== undefined) {
      // What the car's health fell by, and who was next to it.
      const lost = log.health - d.carHealth;
      if (log.healthOf === d && lost > 0.5) {
        const beside = (g, me) => {
          const a = g.traffic.agents.filter((c) => !c.away).sort((m, n) => Math.hypot(m.x - me.x, m.z - me.z) - Math.hypot(n.x - me.x, n.z - me.z))[0];
          const dx = a ? a.x - me.x : 0, dz = a ? a.z - me.z : 0, s = Math.sin(me.heading), c = Math.cos(me.heading);
          return a && { ahead: +(dx * s + dz * c).toFixed(1), side: +(dx * c - dz * s).toFixed(1), speed: +a.speed.toFixed(1), locked: a.sceneLocked, x: Math.round(a.x), z: Math.round(a.z) };
        };
        const near = (cars) => Math.round(Math.min(...cars.map((c) => Math.hypot(c.x - q.x, c.z - q.z))) * 10) / 10;
        log.hits.push({ map: window.curbsidePage.map, lost: Math.round(lost), left: Math.round(d.carHealth), speed: Math.round(Math.hypot(q.vx, q.vz)), police: near(d.policeForce.slots.filter((s) => s.inDuty).map((s) => s.phys)), traffic: near(d.traffic.agents.filter((a) => !a.away)), beast: near(d.wildlife?.animals ?? []), next: beside(d, q), sinceOver: Math.round((t - (log.overAt ?? t)) / 1000) });
      }
      if (log.healthOf && log.healthOf !== d) log.overAt = t;
      log.health = d.carHealth;
      log.healthOf = d;
    }
    if (mend && q) log.health = q.damage.health = q.damage.maxHealth;
    if (!d?.playerPhys || !d.crossing || d.crossing.phase !== 'roam') return;
    let h = projection;
    if (!h || d.onFoot || d.ended || d.carHealth <= 0) return;
    if (d.crossing === start) {
      if (h.off > road.width / 2) {
        // Far off the route, a nearest point could cut across a bend or
        // advance over the gate. Return to the last known point instead.
        const far = h.off > 30;
        console.warn(`[travel] ${origin} to ${goal}: ${h.off.toFixed(1)} m off centre, returning to ${far ? 'last road point' : 'lane'} at speed ${Math.hypot(q.vx, q.vz).toFixed(1)} m/s`);
        if (far) h = lastOnRoad;
      } else lastOnRoad = h;
    } else if (h.off > 30) return; // Never rescue a bad landing in the new town.
    // Out on the way there; in once over.
    const out = window.curbsidePage.map === goal && d.crossing !== start ? -1 : 1;
    // The lane ahead clear: this is about the road, not about rear-ending whoever is slow on it.
    for (const a of d.traffic.agents) {
      if (a.away) continue;
      const ax = a.x - d.playerPhys.x, az = a.z - d.playerPhys.z;
      const ahead = ax * h.ox * out + az * h.oz * out;
      if (ahead > -4 && ahead < 45 && Math.abs(-ax * h.oz * out + az * h.ox * out) < 3) d.traffic.recycleAgentNear(a, d.playerPhys.x, d.playerPhys.z, 220, 900);
    }
    // Held on its lane as on a rail (a slow machine's frames are too far apart to steer by); its speed is its own.
    const p = d.playerPhys;
    const ox = h.ox * out, oz = h.oz * out;
    const v = Math.hypot(p.vx, p.vz);
    d.car.position.x = p.x = h.x - oz * lane;
    d.car.position.z = p.z = h.z + ox * lane;
    d.car.yaw = p.heading = Math.atan2(ox, oz);
    p.vx = ox * v;
    p.vz = oz * v;
  };
  return true;
}
