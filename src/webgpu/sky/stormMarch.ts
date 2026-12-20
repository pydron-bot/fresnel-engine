import {
  abs,
  Break,
  clamp,
  dot,
  exp,
  float,
  If,
  length,
  Loop,
  max,
  min,
  mix,
  pow,
  sin,
  smoothstep,
  step,
  texture3DLevel,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { StormFront } from './stormFront';
import type { CloudSystem } from './clouds';
import { formationLighting } from './formationScatter';

type N = any;
/** A single shared interval keeps intersecting cells and rain in depth order.
 * Integrate extinction once, even at the intersection of three cloud walls. */
export function marchStorm(
  front: StormFront,
  sky: CloudSystem,
  origin: N,
  rd: N,
  wall: N,
  isGround: N,
  jitter: N,
  localDepth?: N,
) {
  const u = sky.uniforms,
    c = front.controls;
  const fields = [front, ...front.companions].map((f) => f.field);
  const count = front.quality === 'phone' ? 54 : front.quality === 'balanced' ? 84 : 126;
  const mist = float(1).toVar(),
    sum = vec3(0).toVar(),
    shadow = float(1).toVar();
  const size = max(1, c.size);
  const density = max(0, c.density).toVar();
  const detail = clamp(c.erosion, 0, 2).toVar();
  const inv = (d: N) =>
    step(vec3(0), d)
      .mul(2)
      .sub(1)
      .div(max(vec3(0.000001), abs(d)))
      .toVar();
  const invView = inv(rd);
  const { foot, lean, span } = front.tornado;
  const active = foot.w.greaterThan(0.001);
  const invSun = inv(u.sunDir);
  const day = smoothstep(-0.07, 0.13, u.sunDir.y).toVar();
  const sample = (index: number, local: N) => texture3DLevel(fields[index], local, float(0));
  const entry = float(1e8).toVar(),
    exit = float(0).toVar();
  const surface = origin.add(rd.mul(wall)).toVar();
  // A tight box per cell includes its leeward rain skirt only when wet.
  const segments = front.volumes.map((v, i) => {
    const center = v.center as N,
      extent = v.extent as N,
      activity = v.activity as N,
      r = v.shower as N;
    const bottom = center.sub(extent.mul(0.5)).toVar(),
      top = bottom.add(extent).toVar();
    const wet = step(0.001, r.w);
    const rainLo = vec3(r.x.sub(r.z), front.floor, r.y.sub(r.z));
    const rainHi = vec3(r.x.add(r.z), activity.w, r.y.add(r.z));
    const lo = mix(bottom, min(bottom, rainLo), wet).sub(origin).mul(invView);
    const hi = mix(top, max(top, rainHi), wet).sub(origin).mul(invView);
    const near = min(lo, hi).toVar(),
      far = max(lo, hi).toVar();
    const start = max(0, max(near.x, max(near.y, near.z))).toVar();
    const end = min(wall, min(far.x, min(far.y, far.z))).toVar();
    If(end.greaterThan(start).and(activity.x.greaterThan(0.001)), () => {
      entry.assign(min(entry, start));
      exit.assign(max(exit, end));
    });
    If(isGround.and(day.greaterThan(0.001)).and(activity.x.greaterThan(0.001)), () => {
      const a = bottom.sub(surface).mul(invSun),
        b = top.sub(surface).mul(invSun);
      const s: N = min(a, b).toVar(),
        e: N = max(a, b).toVar();
      const hit = max(0, max(s.x, max(s.y, s.z))).toVar();
      If(min(e.x, min(e.y, e.z)).greaterThan(hit), () => {
        const p = surface.add(u.sunDir.mul(hit)).sub(bottom).div(extent);
        const vis = pow(max(0.001, sample(i, p).g), density);
        shadow.mulAssign(mix(1, vis, day.mul(c.shadow).mul(activity.x)));
      });
    });
    return { start, end, bottom, center, extent, activity, r };
  });
  // Give a dry funnel its own ray interval. The top can flare out under the cloud
  // while the narrower foot and dust sit outside the rain curtain.
  const funnelNear = float(1).toVar(),
    funnelFar = float(-1).toVar();
  If(active, () => {
    // Approximate the lower funnel's contact shadow with a slim tilted cylinder.
    // The cloud shadow takes over aloft. No second density march is needed.
    If(isGround.and(day.greaterThan(0.001)), () => {
      const h = max(0, surface.y.sub(front.floor).div(span)).toVar();
      const delta = surface.xz.sub(foot.xy).sub(lean.xy.mul(h));
      const ray = u.sunDir.xz.sub(lean.xy.mul(u.sunDir.y.div(span)));
      const along = max(
        0,
        dot(delta, ray)
          .negate()
          .div(max(0.0001, dot(ray, ray))),
      ).toVar();
      const radius = length(delta.add(ray.mul(along))).div(foot.z);
      const core = float(1).sub(smoothstep(0.3, 2, radius));
      const weight = float(1).sub(smoothstep(0.32, 0.82, h.add(u.sunDir.y.mul(along).div(span))));
      shadow.mulAssign(float(1).sub(core.mul(weight).mul(day).mul(c.shadow).mul(foot.w)));
    });
    const cap = foot.xy.add(lean.xy);
    const pad = abs(lean.zw).add(foot.z.mul(13));
    const lo = min(foot.xy, cap).sub(pad);
    const hi = max(foot.xy, cap).add(pad);
    const a = vec3(lo.x, front.floor, lo.y).sub(origin).mul(invView);
    const b = vec3(hi.x, front.floor.add(span), hi.y).sub(origin).mul(invView);
    const near = min(a, b).toVar(),
      far = max(a, b).toVar();
    funnelNear.assign(max(0, max(near.x, max(near.y, near.z))));
    funnelFar.assign(min(wall, min(far.x, min(far.y, far.z))));
    If(funnelFar.greaterThan(funnelNear), () => {
      entry.assign(min(entry, funnelNear));
      exit.assign(max(exit, funnelFar));
    });
  });
  If(exit.greaterThan(entry), () => {
    const samples = clamp(front.stepScale, 0.55, 1).mul(count).round().toVar();
    const dt = exit.sub(entry).div(samples).toVar();
    const t: N = entry.add(dt.mul(jitter)).toVar();
    const shade = formationLighting(u, rd, c.haze);
    // Snow descends more slowly, filling a diffuse silver veil between streaks.
    const fall = front.clock.mul(mix(float(0.036), float(0.007), front.ice)).toVar();
    const time = c.time.mul(0.012).toVar();
    const angle = c.spin.mul(c.time).mul(0.06).toVar();
    const rainLight = mix(u.skyShadow, u.skyHoriz, 0.38).mul(vec3(0.215, 0.29, 0.4));
    const snowLight = u.skyHoriz.mul(vec3(0.62, 0.77, 0.95)).add(u.sunCol.mul(day).mul(0.16));
    const shaftLight = mix(rainLight, snowLight, front.ice).toVar();
    Loop(count, () => {
      If(mist.lessThan(0.003).or(t.greaterThanEqual(exit)), () => {
        Break();
      });
      const p = origin.add(rd.mul(t)).toVar();
      const air = vec3(
        p.x.sub(time.mul(c.shear).mul(p.y.add(0.55))),
        p.y.sub(time),
        p.z.sub(time.mul(0.23)),
      ).toVar();
      const swirl = angle.add(p.y.mul(1.4).mul(c.spin));
      const q = vec3(
        air.x.mul(swirl.cos()).sub(air.z.mul(swirl.sin())),
        air.y,
        air.x.mul(swirl.sin()).add(air.z.mul(swirl.cos())),
      ).toVar();
      const billow = texture3DLevel(sky.shapeTex, q.mul(2.5), float(0)).toVar();
      const warp = billow.rgb
        .sub(vec3(0.31, 0.48, 0.48))
        .mul(0.117)
        .mul(detail)
        .toVar();
      const mass = float(0).toVar(),
        light = vec3(0).toVar(),
        beam = float(0).toVar();
      const slope = vec2(0).toVar();
      const rain = float(0).toVar(),
        flash = float(0).toVar();
      for (let i = 0; i < segments.length; i++) {
        const { start, end, bottom, center, extent, activity, r } = segments[i];
        If(t.greaterThanEqual(start).and(t.lessThanEqual(end)), () => {
          const local = p.sub(bottom).div(extent).toVar();
          const edge = min(local, vec3(1).sub(local)).toVar();
          If(min(edge.x, min(edge.y, edge.z)).greaterThan(0), () => {
            const uvw = local.add(warp.mul(smoothstep(vec3(0), vec3(0.14), edge)));
            const f = sample(i, uvw).toVar();
            // Growing turrets condense from their base. In decaying cells
            // the thinner extremities evaporate before the core.
            const w = f.r
              .mul(smoothstep(0.008, 0.275, activity.x))
              .mul(
                float(1).sub(smoothstep(activity.x.mul(0.71).add(0.37), activity.x.mul(0.71).add(0.65), local.y)),
              )
              .toVar();
            mass.addAssign(w);
            light.addAssign(f.gba.mul(w));
            beam.addAssign(activity.z.mul(w));
            If(activity.y.greaterThan(0.001), () => {
              // Zig-zagging luminous channel embedded in the cloud. Falloff
              // is evaluated in 3D so the unlit side can occlude the flash.
              const h = local.y;
              const k = sin(h.mul(33))
                .mul(0.036)
                .add(sin(h.mul(87)).mul(0.016))
                .add(sin(h.mul(237)).mul(0.006));
              const radial = length(local.xz.sub(vec2(k.add(0.49), k.mul(0.57).add(0.65))));
              const core = exp(radial.mul(-116)).mul(52);
              const halo = exp(radial.mul(-8)).mul(3.2);
              flash.addAssign(
                activity.y
                  .mul(core.add(halo))
                  .mul(smoothstep(0.08, 0.28, h))
                  .mul(float(1).sub(smoothstep(0.56, 0.89, h))),
              );
            });
          });
          If(r.w.greaterThan(0.001).and(p.y.lessThan(activity.w)).and(p.y.greaterThan(front.floor)), () => {
            const height = p.y
              .sub(front.floor)
              .div(max(0.001, activity.w.sub(front.floor)))
              .toVar();
            const offset = p.xz.sub(mix(r.xy, center.xz, height)).toVar();
            const taper = float(1).sub(smoothstep(0.15, 1, length(offset).div(r.z)));
            slope.addAssign(r.xy.sub(center.xz).mul(height).mul(taper));
            rain.addAssign(r.w.mul(taper).mul(float(1).sub(smoothstep(0.76, 1, height))));
            flash.addAssign(activity.y.mul(taper).mul(height).mul(0.22));
          });
        });
      }
      const sigma = float(0).toVar(),
        energy = vec3(0).toVar();
      If(mass.greaterThan(0.001), () => {
        const cells = texture3DLevel(sky.detailTex, q.mul(8).add(billow.rgb.mul(0.16)), float(0)).toVar();
        const structure = billow.g.mul(0.39).add(cells.r.mul(0.35)).add(cells.g.mul(0.19)).add(cells.a.mul(0.07));
        const erosion = float(0.54).sub(structure.sub(0.5).mul(2.15)).toVar();
        if (front.quality !== 'phone') {
          const fringe = texture3DLevel(sky.detailTex, q.mul(23).add(cells.rgb.mul(0.13)), float(0));
          erosion.addAssign(float(0.48).sub(fringe.r).mul(0.56));
        }
        const d = max(0, mass.sub(clamp(erosion, 0.03, 0.96).mul(0.71).mul(detail)))
          .mul(112)
          .mul(density)
          .toVar();
        const field = vec4(mass, light.div(mass)).toVar();
        const source = shade(field, density, cells.r, detail, c.bounce, t.mul(size), beam.div(mass), flash);
        sigma.addAssign(d);
        energy.addAssign(source.mul(d));
      });
      // Density follows the same bent axis and peak-wind radius as Tornado.windAt.
      // Integrate it alongside the storm so nearby terrain, rain and cloud all occlude it.
      If(t.greaterThanEqual(funnelNear).and(t.lessThanEqual(funnelFar)), () => {
        const h = clamp(p.y.sub(front.floor).div(span), 0, 1).toVar();
        const axis = foot.xy.add(lean.xy.mul(h)).add(lean.zw.mul(h.mul(float(1).sub(h)).mul(4)));
        const delta = p.xz.sub(axis).div(foot.z).toVar();
        const width = h.mul(h).mul(h).mul(h).mul(8).add(h.mul(0.22)).add(1).toVar();
        const r = length(delta).toVar();
        If(r.lessThan(max(width.mul(1.4), 3.6)), () => {
          // Counter-rotate the texture lookup so wisps travel with the ascending air.
          // Twist the outer wall with height to draw helical bands of condensation.
          const turn = front.clock.mul(0.57).sub(h.mul(5.8)).toVar();
          const spun = vec2(
            delta.x.mul(turn.cos()).add(delta.y.mul(turn.sin())),
            delta.y.mul(turn.cos()).sub(delta.x.mul(turn.sin())),
          )
            .mul(0.118)
            .div(width.sqrt())
            .toVar();
          const grain = texture3DLevel(
            sky.detailTex,
            vec3(spun.x, h.mul(1.1).sub(front.clock.mul(0.026)), spun.y),
            float(0),
          ).toVar();
          const eddy = grain.r.mul(0.68).add(grain.g.mul(0.32)).toVar();
          const shell = r.div(width).sub(eddy.sub(0.5).mul(0.7)).toVar();
          const column = float(1)
            .sub(smoothstep(0.52, 1.22, shell))
            .mul(float(1).sub(smoothstep(0.83, 1, h)))
            .mul(eddy.add(0.66))
            .div(width)
            .toVar();
          const dust = float(1)
            .sub(smoothstep(0.04, 0.2, h))
            .mul(float(1).sub(smoothstep(1, 3.6, r)))
            .mul(smoothstep(0.21, 0.72, eddy.add(grain.a.mul(0.12))))
            .toVar();
          const thick = column.add(dust).mul(foot.w).mul(2.2).div(foot.z).toVar();
          const rim = smoothstep(-0.35, 1, dot(delta, u.sunDir.xz).div(max(0.01, r)));
          const key = u.sunCol.mul(day).mul(rim).mul(eddy).mul(0.36);
          const tint = mix(vec3(0.85, 0.91, 1), vec3(1.42, 0.86, 0.47), dust);
          const light = u.skyShadow
            .mul(0.12)
            .add(key)
            .add(vec3(0.48, 0.66, 1).mul(front.volumes[0].activity.y).mul(h))
            .mul(tint);
          sigma.addAssign(thick);
          energy.addAssign(light.mul(thick));
        });
      });
      If(rain.greaterThan(0.001), () => {
        // Stretched, falling cells form translucent shafts with a ragged veil.
        // Integrate in the same units as cloud extinction and stop at terrain.
        const streak = texture3DLevel(
          sky.detailTex,
          vec3(p.x.add(slope.x).mul(9.5).sub(time), p.y.add(fall).mul(0.86), p.z.add(slope.y).mul(9.7)).add(
            billow.rgb.mul(0.062),
          ),
          float(0),
        ).toVar();
        const curtains = smoothstep(0.31, 0.7, streak.r.mul(0.73).add(streak.g.mul(0.27)));
        const d = rain
          .mul(curtains.mul(5.5).add(1.75).add(front.ice.mul(1.6)))
          .mul(0.96)
          .toVar();
        sigma.addAssign(d);
        energy.addAssign(shaftLight.add(vec3(0.72, 0.81, 1).mul(flash)).mul(d));
      });
      const alpha = float(1)
        .sub(exp(sigma.mul(dt).negate()))
        .toVar();
      sum.addAssign(energy.mul(alpha).mul(mist).div(max(0.0001, sigma)));
      if (localDepth) localDepth.addAssign(vec2(t, 1).mul(alpha).mul(mist));
      mist.mulAssign(float(1).sub(alpha));
      t.addAssign(dt);
    });
  });
  return vec4(sum, mist.mul(shadow));
}
