/**
 * Native WGSL / GLSL implementation of `islandBuildings.ts` `wallMaterial`, collapsing its large branching
 * TSL AST (`If`, `addWindow`, `ubHash`, `ubNoise`, `logs`, `snowed`) into a single `FunctionNode` returning
 * `mat4(vec4(color, 1), vec4(glow, masonry), 0, 0)`.
 */
import { worldLight } from '../../../src/kits/urban/index';
import { islandEnv, islandFlyer } from './ubTsl';
import { DualNativeNode, GLSL_PRELUDE_FNS, WGSL_PRELUDE_FNS, makeGlslFn, makeWgslFn, type N } from './nativeNode';

function buildWgsl(country: boolean, port: boolean) {
  const cFlag = country ? '1.0' : '0.0';
  const pFlag = port ? '1.0' : '0.0';
  const fnHelpers = [
    makeWgslFn(`
fn feIWLogs(y: f32, seed: f32) -> vec3<f32> {
  let f = fract(y / 0.3);
  let row = floor(y / 0.3);
  let wood = vec3<f32>(0.5, 0.33, 0.2) * (feGHash(vec2<f32>(row, seed * 53.0)) * 0.3 + 0.82);
  let c = wood * (sin(f * 3.1416) * 0.45 + 0.62);
  return mix(c, vec3<f32>(0.78, 0.74, 0.64), step(f, 0.07));
}
`, WGSL_PRELUDE_FNS),
    makeWgslFn(`
fn feIWAccent(hsh: f32, roofC: vec3<f32>, isCountry: f32) -> vec3<f32> {
  if (isCountry > 0.5) {
    return select(
      select(
        select(
          select(roofC * 0.85, vec3<f32>(0.7, 0.52, 0.18), hsh < 0.7),
          vec3<f32>(0.13, 0.17, 0.28),
          hsh < 0.58,
        ),
        vec3<f32>(0.14, 0.26, 0.17),
        hsh < 0.42,
      ),
      vec3<f32>(0.5, 0.14, 0.1),
      hsh < 0.22,
    );
  }
  return select(
    select(
      select(
        select(
          select(roofC * 0.85, vec3<f32>(0.95, 0.78, 0.3), hsh < 0.74),
          vec3<f32>(0.85, 0.42, 0.35),
          hsh < 0.64,
        ),
        vec3<f32>(0.17, 0.33, 0.22),
        hsh < 0.5,
      ),
      vec3<f32>(0.14, 0.2, 0.36),
      hsh < 0.34,
    ),
    vec3<f32>(0.1, 0.42, 0.45),
    hsh < 0.18,
  );
}
`),
    makeWgslFn(`
fn feIWAddWin(
  uu: f32, vv: f32, cu: f32, cv: f32, hw: f32, hh: f32, bars: f32, shutters: f32,
  st: vec4<f32>, loc: vec2<f32>
) -> mat2x4<f32> {
  let du = uu - cu;
  let dv = vv - cv;
  let inner = step(abs(du), hw) * step(abs(dv), hh);
  let outer = step(abs(du), hw + 0.08) * step(abs(dv), hh + 0.08);
  let sill = step(abs(du), hw + 0.16) * step(abs(dv + hh + 0.13), 0.05);
  let bar = inner * bars * max(step(abs(du), 0.03), step(abs(dv), 0.03));
  let gGlass = max(st.x, inner - bar);
  let gFrame = max(st.y, max(max(outer - inner, sill), bar));
  let gShut = max(st.z, shutters * step(abs(abs(du) - (hw + 0.3)), 0.2) * step(abs(dv), hh + 0.08));
  let nextLoc = select(loc, vec2<f32>(du / hw, dv / hh), inner > 0.5);
  return mat2x4<f32>(vec4<f32>(gGlass, gFrame, gShut, st.w), vec4<f32>(nextLoc, 0.0, 0.0));
}
`),
  ];

  return makeWgslFn(`
fn feIslandWall(
  boxV: vec4<f32>, roofC: vec3<f32>, wall: vec3<f32>, vLocal: vec3<f32>, n: vec3<f32>, vSize: vec3<f32>, world: vec3<f32>,
  snowUp: f32, time: f32, night: f32, late: f32, skyTint: vec3<f32>,
  snowU: f32, wetness: f32, sunDir: vec3<f32>, cloudShape: vec4<f32>, cloudPlane: vec4<f32>, flyer: vec4<f32>,
  tex: texture_2d<f32>
) -> mat4x4<f32> {
  let kind = boxV.x;
  let seed = boxV.y;
  let h = vLocal.y * vSize.y;
  var outC = vec3<f32>(0.0);
  var glowOut = vec3<f32>(0.0);
  var masonry = 0.0;
  var done = 0.0;
  let seedOff = vec2<f32>(floor(seed * 997.0));

  if (kind > 12.5) {
    let qx = select(vLocal.x * vSize.x, vLocal.z * vSize.z, abs(n.x) > 0.5);
    let row = floor(h / 0.32);
    let st = feGHash(vec2<f32>(floor(qx / 0.42 + row * 0.5), row));
    var c = wall * (st * 0.3 + 0.78) * (1.0 - max(step(0.86, fract(h / 0.32)), step(fract(qx / 0.42 + row * 0.5), 0.07)) * 0.35);
    if (n.y > 0.5) {
      c = mix(c, vec3<f32>(0.05), step(length(vLocal.xz * vSize.xz), 0.25));
    }
    outC = c;
    done = 1.0;
  } else if (kind > 11.5) {
    let width = select(vSize.z, vSize.x, abs(n.z) > 0.5);
    let u = vLocal.x * width;
    var c = wall * (feGHash(vec2<f32>(floor(u / 0.3), 2.0)) * 0.1 + 0.9) * (1.0 - step(fract(u / 0.3), 0.06) * 0.18);
    if (abs(n.y) > 0.5) {
      outC = wall * 0.8;
    } else if (n.z < 0.5) {
      outC = c * 0.8;
    } else {
      c = mix(c, vec3<f32>(0.93, 0.9, 0.84), max(step(vSize.y - 0.28, h), step(width * 0.5 - 0.16, abs(u))));
      outC = c * (1.0 - step(abs(h - vSize.y + 0.33), 0.04) * 0.3);
    }
    done = 1.0;
  } else if (kind > 9.5) {
    let metal = vec3<f32>(0.7, 0.72, 0.74) * (feGNoise(world.xz * 2.0, tex) * 0.06 + 0.94);
    let p = vLocal.xz * vSize.xz;
    if (vSize.x < 0.5) {
      outC = metal * select(0.62, 0.25, n.y > 0.5);
    } else if (n.y < -0.5) {
      outC = metal * 0.5;
    } else if (kind > 10.5) {
      let inner = step(abs(p.x), vSize.x * 0.5 - 0.1) * step(abs(p.y), vSize.z * 0.5 - 0.1);
      let glass = mix(vec3<f32>(0.12, 0.17, 0.22), skyTint * 0.7, 0.45 - vLocal.x * 0.2);
      outC = select(mix(metal, glass, inner), metal * 0.85, n.y < 0.5);
    } else if (n.y > 0.5) {
      let f = p - vec2<f32>(vSize.x * 0.15, 0.0);
      let r = length(f);
      let blade = step(0.5, fract(atan2(f.y, f.x) / 6.2832 * 3.0 + time * (seed + 1.5)));
      var c = mix(metal, vec3<f32>(0.1 + blade * 0.1), step(r, 0.38));
      c = mix(c, metal * 0.6, step(abs(r - 0.4), 0.03));
      outC = c * (1.0 - step(fract(p.y / 0.12), 0.3) * step(0.45, r) * step(p.x, -0.15) * 0.15);
    } else {
      outC = metal * (step(0.4, fract(h / 0.07)) * 0.22 + 0.78) * (step(0.1, h) * 0.15 + 0.85);
    }
    done = 1.0;
  } else if (n.y > 0.5) {
    let edge = min(0.5 - abs(vLocal.x), 0.5 - abs(vLocal.z)) * min(vSize.x, vSize.z);
    if (kind > 5.5 && kind < 6.5) {
      outC = wall * (step(0.5, fract(vLocal.x * vSize.x / 0.3 + 0.5)) * 0.15 + 0.85);
    } else if (kind > 2.5 && kind < 3.5) {
      let t = mix(roofC, vec3<f32>(0.86, 0.87, 0.88), 0.6) * (step(0.5, fract(vLocal.z * vSize.z / 0.6)) * 0.1 + 0.9);
      outC = t * mix(0.8, 1.0, smoothstep(0.0, 0.3, edge));
    } else {
      var r = mix(roofC, vec3<f32>(0.8, 0.8, 0.78), 0.4) * (feGNoise(world.xz * 0.7, tex) * 0.1 + 0.9);
      r *= 1.0 - step(fract(vLocal.z * vSize.z / 1.5), 0.04) * 0.07;
      r *= 1.0 - step(0.86, feGHash(floor(world.xz / 2.3) + vec2<f32>(7.0))) * 0.08;
      r *= mix(0.72, 1.0, smoothstep(0.3, 0.75, edge));
      if (kind > 8.5) {
        let p = vec2<f32>(vLocal.x * vSize.x, vLocal.z * vSize.z + vSize.z * 0.18);
        let rr = length(p);
        let hx = abs(p.x);
        let hz = abs(p.y);
        let mark = max(step(abs(rr - 3.0), 0.16), max(step(abs(hx - 0.75), 0.17) * step(hz, 1.2), step(hx, 0.75) * step(hz, 0.15)));
        r = mix(r, mix(vec3<f32>(0.24, 0.26, 0.28), vec3<f32>(0.95), mark), step(rr, 3.4));
      }
      outC = mix(r, wall * 1.05, step(edge, 0.3));
    }
    done = 1.0;
  } else if (n.y < -0.5) {
    outC = wall * 0.5;
    done = 1.0;
  }

  if (done < 0.5) {
    let front = n.z > 0.5;
    let back = n.z < -0.5;
    let width = select(vSize.z, vSize.x, abs(n.z) > 0.5);
    let u = select(-vLocal.z * sign(n.x), vLocal.x * sign(n.z), abs(n.z) > 0.5) * width;
    let v = h;
    var c = wall * (feGNoise(world.xz * 1.3 + vec2<f32>(world.y), tex) * 0.06 + 0.94);
    if (kind > 5.5 && kind < 6.5) {
      let plank = fract(vLocal.z * vSize.z / 0.32);
      outC = wall * (feGHash(vec2<f32>(floor(vLocal.z * vSize.z / 0.32), 3.0)) * 0.18 + 0.82) * (step(0.1, plank) * 0.15 + 0.85);
    } else {
      var winSt = vec4<f32>(0.0); // x:gGlass, y:gFrame, z:gShut, w:unused
      var gLocal = vec2<f32>(0.0);
      var glass = 0.0;
      var door = 0.0;
      var idx = 0.0;
      var trim = select(vec3<f32>(0.95, 0.94, 0.9), min(roofC * 1.15, vec3<f32>(1.0)), (wall.x + wall.y + wall.z) * 0.333 > 0.92);
      var doorC = feIWAccent(fract(seed * 23.7), roofC, ${cFlag});
      let half = width * 0.5;

      if (kind < 0.5) {
        var sid = fract(seed * 37.0);
        let isLog = ${cFlag} > 0.5 && sid < 0.45;
        if (${cFlag} > 0.5) {
          if (isLog) { c = feIWLogs(world.y, seed); }
          if (sid >= 0.45 && sid < 0.6) { sid = 0.7; }
        }
        if (!isLog) {
          if (sid < 0.6) {
            let f = fract(v / 0.2);
            c *= (f * 0.04 + 0.96) * (1.0 - smoothstep(0.8, 1.0, f) * 0.13);
          } else if (sid < 0.85) {
            let b = abs(fract(u / 0.6) - 0.5) * 0.6;
            c *= 1.0 + step(b, 0.035) * 0.07 - step(0.035, b) * step(b, 0.06) * 0.08;
          } else {
            let row = floor(v / 0.24);
            let t = u / 0.22 + row * 0.5;
            c *= (feGHash(vec2<f32>(floor(t), row)) * 0.08 + 0.92) * (1.0 - step(0.85, fract(v / 0.24)) * 0.12 - step(fract(t), 0.06) * 0.08);
          }
        }
        let shutters = step(fract(seed * 11.3), 0.55);
        c *= 1.0 - smoothstep(vSize.y - 0.7, vSize.y - 0.2, v) * 0.18;
        c = mix(c, trim, max(step(half - 0.14, abs(u)), step(vSize.y - 0.2, v)));
        if (v < 0.45) {
          if (${cFlag} > 0.5) {
            let st = feGHash(floor(vec2<f32>(u / 0.5 + step(0.22, v) * 0.5, v / 0.22)));
            c = vec3<f32>(0.5, 0.49, 0.46) * (st * 0.35 + 0.75) * (1.0 - step(fract(v / 0.22), 0.12) * 0.3);
          } else {
            let lat = max(step(fract((u + v) / 0.2), 0.25), step(fract((u - v) / 0.2), 0.25));
            c = mix(vec3<f32>(0.07), trim * 0.8, max(lat, step(0.38, v)));
          }
        }
        if (front) {
          door = step(abs(u), 0.48) * step(abs(v - 1.1), 1.05);
          winSt.y = step(abs(u), 0.58) * step(abs(v - 1.15), 1.15) - door;
          var r = feIWAddWin(u, v, width * -0.28, 1.6, 0.55, 0.55, 1.0, shutters, winSt, gLocal);
          winSt = r[0]; gLocal = r[1].xy;
          r = feIWAddWin(u, v, width * 0.28, 1.6, 0.55, 0.55, 1.0, shutters, winSt, gLocal);
          winSt = r[0]; gLocal = r[1].xy;
          idx = step(0.0, u);
        } else {
          let cell = floor(u / 3.0 + 0.5);
          if (abs(u) < half - 1.0) {
            let r = feIWAddWin(fract(u / 3.0 + 0.5) * 3.0 - 1.5, v, 0.0, 1.6, 0.42, 0.5, 1.0, 0.0, winSt, gLocal);
            winSt = r[0]; gLocal = r[1].xy;
          }
          idx = cell + select(20.0, 10.0, back) + n.x * 5.0;
        }
      } else if (kind < 1.5 || (kind > 3.5 && kind < 4.5)) {
        if (${cFlag} > 0.5) {
          let bb = abs(fract(u / 0.5) - 0.5) * 0.5;
          c *= (feGHash(vec2<f32>(floor(u / 0.5), 4.0)) * 0.08 + 0.92) * (1.0 + step(bb, 0.03) * 0.06 - step(0.03, bb) * step(bb, 0.05) * 0.08);
        } else {
          c *= feGNoise(vec2<f32>(u, v) * 5.0, tex) * 0.08 + 0.95;
        }
        c = mix(c, trim, step(vSize.y - 0.4, v));
        c *= 1.0 - step(abs(v - vSize.y + 0.44), 0.04) * 0.2;
        if (front) {
          let bay = fract(u / 3.2 + 0.5);
          glass = step(0.07, bay) * step(bay, 0.93) * step(0.35, v) * step(v, 2.8) * step(abs(u), half - 0.5);
          glass *= 1.0 - step(abs(v - 2.2), 0.03);
          door = step(abs(u), 0.75) * step(abs(v - 1.15), 1.15);
          let awning = step(2.9, v) * step(v, 3.3) * step(abs(u), half - 0.3);
          c = mix(c, mix(roofC, vec3<f32>(0.95), step(0.5, fract(u / 0.9))) * (1.0 - step(3.22, v) * 0.25), awning);
          if (kind > 3.5) {
            door = step(abs(u), 2.2) * step(abs(v - 1.8), 1.8);
            glass = 0.0;
            doorC = wall * (step(0.5, fract(v / 0.3)) * 0.1 + 0.75);
          }
        } else if (back) {
          door = step(abs(u - half * 0.45), 0.5) * step(abs(v - 1.05), 1.05);
          doorC = vec3<f32>(0.45, 0.47, 0.5);
        } else {
          if (abs(u) < half - 1.5) {
            let r = feIWAddWin(fract(u / 4.0 + 0.5) * 4.0 - 2.0, v, 0.0, 1.9, 0.45, 0.5, 1.0, 0.0, winSt, gLocal);
            winSt = r[0]; gLocal = r[1].xy;
          }
          idx = floor(u / 4.0) + 30.0;
        }
      } else if (kind < 2.5) {
        c *= feGNoise(vec2<f32>(u, v) * 5.0, tex) * 0.08 + 0.95;
        let floorV = step(3.3, v);
        let lv = v - floorV * 3.3;
        let bay = fract(u / 3.6 + 0.5) * 3.6 - 1.8;
        doorC = feIWAccent(fract(seed * 23.7 + 0.3), roofC, ${cFlag});
        if (front) {
          if (abs(u) < half - 0.8) {
            door = step(abs(bay + 0.9), 0.45) * step(abs(lv - 1.0), 1.0);
            let r = feIWAddWin(bay, lv, 0.6, 1.5, 0.55, 0.45, 0.0, 0.0, winSt, gLocal);
            winSt = r[0]; gLocal = r[1].xy;
          }
          idx = floor(u / 3.6 + 0.5) + floorV * 40.0;
          c = mix(c, vec3<f32>(0.85), step(abs(v - 3.25), 0.12));
          let rail = max(step(abs(v - 4.2), 0.04), step(fract(u / 0.16), 0.22) * step(3.37, v) * step(v, 4.2));
          c = mix(c, trim, rail);
          door *= 1.0 - rail;
          winSt.x *= 1.0 - rail;
          winSt.y *= 1.0 - rail;
        } else {
          if (back) {
            let r = feIWAddWin(bay, lv, 0.0, 1.65, 0.55, 0.42, 1.0, 0.0, winSt, gLocal);
            winSt = r[0]; gLocal = r[1].xy;
          }
          idx = floor(u / 3.6 + 0.5) + floorV * 40.0 + 80.0;
        }
      } else if ((kind > 6.5 && kind < 7.5) || kind > 8.5) {
        c *= 1.0 - step(fract(v / 1.4), 0.03) * 0.06 - step(fract(u / 2.4), 0.02) * 0.05;
        let band = step(abs(v - 3.35), 0.22);
        c = mix(c, select(vec3<f32>(0.1, 0.22, 0.55), vec3<f32>(0.72, 0.08, 0.1), kind > 8.5), band);
        trim = vec3<f32>(0.32, 0.34, 0.37);
        if (front) {
          glass = step(abs(u), 1.1) * step(abs(v - 1.2), 1.2) * (1.0 - step(abs(u), 0.03));
          if (abs(u) > 1.9 && abs(u) < half - 0.9) {
            let r = feIWAddWin(fract(u / 3.0 + 0.5) * 3.0 - 1.5, v, 0.0, 1.6, 1.2, 0.55, 0.0, 0.0, winSt, gLocal);
            winSt = r[0]; gLocal = r[1].xy;
          }
          idx = floor(u / 3.0 + 0.5) + 50.0;
        } else {
          if (!back && abs(u) < half - 1.0) {
            let r = feIWAddWin(fract(u / 3.0 + 0.5) * 3.0 - 1.5, v, 0.0, 1.7, 1.0, 0.45, 0.0, 0.0, winSt, gLocal);
            winSt = r[0]; gLocal = r[1].xy;
          }
          idx = floor(u / 3.0 + 0.5) + 60.0 + n.x * 5.0;
        }
      } else if (kind < 3.5) {
        c *= step(0.5, fract(u / 0.12)) * 0.06 + 0.94;
        c = mix(c, roofC, step(abs(v - 1.6), 0.18) * 0.9);
        trim = vec3<f32>(0.78, 0.8, 0.82);
        doorC = c * 0.8;
        if (abs(n.x) > 0.5) {
          let r = feIWAddWin(fract(u / 3.5 + 0.5) * 3.5 - 1.75, v, 0.0, 1.55, 0.6, 0.35, 0.0, 0.0, winSt, gLocal);
          winSt = r[0]; gLocal = r[1].xy;
          door = step(abs(u), 0.4) * step(abs(v - 1.0), 1.0) * step(0.0, n.x);
          idx = floor(u / 3.5 + 0.5) + n.x * 7.0;
        } else if (front) {
          let r = feIWAddWin(u, v, 0.0, 1.55, 0.6, 0.4, 0.0, 0.0, winSt, gLocal);
          winSt = r[0]; gLocal = r[1].xy;
        }
      }

      if (${pFlag} > 0.5) {
        let start = select(3.46, 6.6, kind == 2.0);
        let row = floor((v - start) / 3.08);
        let rowBase = start + row * 3.08;
        let columns = max(1.0, floor(width / 3.15));
        let bay = (u / width + 0.5) * columns;
        let loc = (fract(bay) - 0.5) * (width / columns);
        if (v > start && rowBase + 2.44 < vSize.y) {
          let tall = v - rowBase;
          let r = feIWAddWin(loc, tall, 0.0, 1.42, 0.98, 0.77, 1.0, 0.0, winSt, gLocal);
          winSt = r[0]; gLocal = r[1].xy;
          idx = floor(bay) + row * 41.0 + n.x * 15.0;
          c *= mix(0.68, 1.0, smoothstep(0.0, 0.23, tall));
        }
        c *= smoothstep(0.0, 1.28, v) * 0.34 + 0.66;
        c *= smoothstep(0.0, 0.66, vSize.y - v) * 0.29 + 0.71;
        masonry = 1.0 - max(max(winSt.x, glass), max(winSt.y, door));
      }

      if (kind > 0.5) {
        c *= 1.0 - (1.0 - smoothstep(0.25, 0.35, v)) * 0.18;
      }
      c = mix(c, trim, winSt.y);
      c = mix(c, feIWAccent(fract(seed * 5.1 + 0.6), roofC, ${cFlag}) * (step(0.5, fract(v / 0.09)) * 0.15 + 0.85), winSt.z * (1.0 - winSt.y));
      let doorIn = door * (1.0 - glass);
      c = mix(c, doorC * (step(0.5, fract(v / 0.7)) * 0.08 + 0.92), doorIn);
      let wid = feGHash(vec2<f32>(idx, kind) + seedOff);
      let lit = step(wid, (1.0 - late) * 0.5 + 0.25);
      let upv = gLocal.y * 0.5 + 0.5;
      var paneC = mix(vec3<f32>(0.1, 0.14, 0.19), skyTint * 0.75, (upv * 0.35 + 0.2) * (1.0 - night));
      paneC += step(fract((u * 0.6 + v * 0.9) / 2.3), 0.09) * 0.16 * (1.0 - night);
      let blind = step(feGHash(vec2<f32>(idx, kind + 3.0) + seedOff), 0.35) * step(1.0 - feGHash(vec2<f32>(idx, 5.0) + seedOff) * 0.7, upv) * winSt.x;
      let slats = vec3<f32>(0.84, 0.8, 0.72) * (step(0.5, fract(v / 0.06)) * 0.15 + 0.85);
      c = mix(c, paneC, max(winSt.x, glass));
      c = mix(c, slats * mix(1.0, 0.25, night), blind);
      let lamp = select(mix(vec3<f32>(1.0, 0.68, 0.34), vec3<f32>(1.0, 0.85, 0.6), feGHash(vec2<f32>(idx, 11.0) + seedOff)), vec3<f32>(0.45, 0.62, 1.0), feGHash(vec2<f32>(idx, kind + 7.0) + seedOff) > 0.82);
      let curtain = step(feGHash(vec2<f32>(idx, 13.0) + seedOff), 0.6) * step(0.55, abs(gLocal.x));
      let gGain = select(0.9, 0.42, ${pFlag} > 0.5);
      let gTint = select(vec3<f32>(0.9, 0.95, 1.0), vec3<f32>(0.34, 0.21, 0.12), ${pFlag} > 0.5);
      glowOut += winSt.x * lit * lamp * night * gGain * (1.0 - curtain * 0.6) * mix(1.0, step(0.5, fract(v / 0.06)) * 0.45 + 0.55, blind);
      glowOut += glass * gTint * (night * 0.85 + 0.15) * 0.5 * (feGHash(vec2<f32>(floor(u / 3.2), 9.0) + seedOff) * 0.4 + 0.6);
      outC = c;
    }
  }

  let bounce = (1.0 - smoothstep(0.3, 4.8, world.y)) * (1.0 - night);
  var col = outC * feGCloudShade(world.xz, night, wetness, sunDir, cloudShape, cloudPlane, flyer, tex) + vec3<f32>(0.055, 0.034, 0.016) * bounce;
  if (${cFlag} > 0.5) {
    let k = smoothstep(0.3, 0.7, snowUp) * clamp(snowU * 1.5 - 0.1, 0.0, 1.0);
    col = mix(col, vec3<f32>(0.6, 0.62, 0.66) * (feGNoise(world.xz * 0.7, tex) * 0.1 + 0.92), k);
  }
  return mat4x4<f32>(vec4<f32>(col, 1.0), vec4<f32>(glowOut, masonry), vec4<f32>(0.0), vec4<f32>(0.0));
}
`, [...WGSL_PRELUDE_FNS, ...fnHelpers]);
}

function buildGlsl(country: boolean, port: boolean) {
  const cFlag = country ? '1.0' : '0.0';
  const pFlag = port ? '1.0' : '0.0';
  const fnHelpers = [
    makeGlslFn(`
vec3 feIWLogs(float y, float seed) {
  float f = fract(y / 0.3);
  float row = floor(y / 0.3);
  vec3 wood = vec3(0.5, 0.33, 0.2) * (feGHash(vec2(row, seed * 53.0)) * 0.3 + 0.82);
  vec3 c = wood * (sin(f * 3.1416) * 0.45 + 0.62);
  return mix(c, vec3(0.78, 0.74, 0.64), step(f, 0.07));
}
`, GLSL_PRELUDE_FNS),
    makeGlslFn(`
vec3 feIWAccent(float hsh, vec3 roofC, float isCountry) {
  if (isCountry > 0.5) {
    return hsh < 0.22 ? vec3(0.5, 0.14, 0.1) : (hsh < 0.42 ? vec3(0.14, 0.26, 0.17) : (hsh < 0.58 ? vec3(0.13, 0.17, 0.28) : (hsh < 0.7 ? vec3(0.7, 0.52, 0.18) : roofC * 0.85)));
  }
  return hsh < 0.18 ? vec3(0.1, 0.42, 0.45) : (hsh < 0.34 ? vec3(0.14, 0.2, 0.36) : (hsh < 0.5 ? vec3(0.17, 0.33, 0.22) : (hsh < 0.64 ? vec3(0.85, 0.42, 0.35) : (hsh < 0.74 ? vec3(0.95, 0.78, 0.3) : roofC * 0.85))));
}
`),
    makeGlslFn(`
mat2x4 feIWAddWin(float uu, float vv, float cu, float cv, float hw, float hh, float bars, float shutters, vec4 st, vec2 loc) {
  float du = uu - cu;
  float dv = vv - cv;
  float inner = step(abs(du), hw) * step(abs(dv), hh);
  float outer = step(abs(du), hw + 0.08) * step(abs(dv), hh + 0.08);
  float sill = step(abs(du), hw + 0.16) * step(abs(dv + hh + 0.13), 0.05);
  float bar = inner * bars * max(step(abs(du), 0.03), step(abs(dv), 0.03));
  float gGlass = max(st.x, inner - bar);
  float gFrame = max(st.y, max(max(outer - inner, sill), bar));
  float gShut = max(st.z, shutters * step(abs(abs(du) - (hw + 0.3)), 0.2) * step(abs(dv), hh + 0.08));
  vec2 nextLoc = inner > 0.5 ? vec2(du / hw, dv / hh) : loc;
  return mat2x4(vec4(gGlass, gFrame, gShut, st.w), vec4(nextLoc, 0.0, 0.0));
}
`),
  ];

  return makeGlslFn(`
mat4 feIslandWall(
  vec4 boxV, vec3 roofC, vec3 wall, vec3 vLocal, vec3 n, vec3 vSize, vec3 world,
  float snowUp, float time, float night, float late, vec3 skyTint,
  float snowU, float wetness, vec3 sunDir, vec4 cloudShape, vec4 cloudPlane, vec4 flyer,
  sampler2D tex
) {
  float kind = boxV.x;
  float seed = boxV.y;
  float h = vLocal.y * vSize.y;
  vec3 outC = vec3(0.0);
  vec3 glowOut = vec3(0.0);
  float masonry = 0.0;
  float done = 0.0;
  vec2 seedOff = vec2(floor(seed * 997.0));

  if (kind > 12.5) {
    float qx = abs(n.x) > 0.5 ? vLocal.z * vSize.z : vLocal.x * vSize.x;
    float row = floor(h / 0.32);
    float st = feGHash(vec2(floor(qx / 0.42 + row * 0.5), row));
    vec3 c = wall * (st * 0.3 + 0.78) * (1.0 - max(step(0.86, fract(h / 0.32)), step(fract(qx / 0.42 + row * 0.5), 0.07)) * 0.35);
    if (n.y > 0.5) {
      c = mix(c, vec3(0.05), step(length(vLocal.xz * vSize.xz), 0.25));
    }
    outC = c;
    done = 1.0;
  } else if (kind > 11.5) {
    float width = abs(n.z) > 0.5 ? vSize.x : vSize.z;
    float u = vLocal.x * width;
    vec3 c = wall * (feGHash(vec2(floor(u / 0.3), 2.0)) * 0.1 + 0.9) * (1.0 - step(fract(u / 0.3), 0.06) * 0.18);
    if (abs(n.y) > 0.5) {
      outC = wall * 0.8;
    } else if (n.z < 0.5) {
      outC = c * 0.8;
    } else {
      c = mix(c, vec3(0.93, 0.9, 0.84), max(step(vSize.y - 0.28, h), step(width * 0.5 - 0.16, abs(u))));
      outC = c * (1.0 - step(abs(h - vSize.y + 0.33), 0.04) * 0.3);
    }
    done = 1.0;
  } else if (kind > 9.5) {
    vec3 metal = vec3(0.7, 0.72, 0.74) * (feGNoise(world.xz * 2.0, tex) * 0.06 + 0.94);
    vec2 p = vLocal.xz * vSize.xz;
    if (vSize.x < 0.5) {
      outC = metal * (n.y > 0.5 ? 0.25 : 0.62);
    } else if (n.y < -0.5) {
      outC = metal * 0.5;
    } else if (kind > 10.5) {
      float inner = step(abs(p.x), vSize.x * 0.5 - 0.1) * step(abs(p.y), vSize.z * 0.5 - 0.1);
      vec3 glass = mix(vec3(0.12, 0.17, 0.22), skyTint * 0.7, 0.45 - vLocal.x * 0.2);
      outC = n.y < 0.5 ? metal * 0.85 : mix(metal, glass, inner);
    } else if (n.y > 0.5) {
      vec2 f = p - vec2(vSize.x * 0.15, 0.0);
      float r = length(f);
      float blade = step(0.5, fract(atan(f.y, f.x) / 6.2832 * 3.0 + time * (seed + 1.5)));
      vec3 c = mix(metal, vec3(0.1 + blade * 0.1), step(r, 0.38));
      c = mix(c, metal * 0.6, step(abs(r - 0.4), 0.03));
      outC = c * (1.0 - step(fract(p.y / 0.12), 0.3) * step(0.45, r) * step(p.x, -0.15) * 0.15);
    } else {
      outC = metal * (step(0.4, fract(h / 0.07)) * 0.22 + 0.78) * (step(0.1, h) * 0.15 + 0.85);
    }
    done = 1.0;
  } else if (n.y > 0.5) {
    float edge = min(0.5 - abs(vLocal.x), 0.5 - abs(vLocal.z)) * min(vSize.x, vSize.z);
    if (kind > 5.5 && kind < 6.5) {
      outC = wall * (step(0.5, fract(vLocal.x * vSize.x / 0.3 + 0.5)) * 0.15 + 0.85);
    } else if (kind > 2.5 && kind < 3.5) {
      vec3 t = mix(roofC, vec3(0.86, 0.87, 0.88), 0.6) * (step(0.5, fract(vLocal.z * vSize.z / 0.6)) * 0.1 + 0.9);
      outC = t * mix(0.8, 1.0, smoothstep(0.0, 0.3, edge));
    } else {
      vec3 r = mix(roofC, vec3(0.8, 0.8, 0.78), 0.4) * (feGNoise(world.xz * 0.7, tex) * 0.1 + 0.9);
      r *= 1.0 - step(fract(vLocal.z * vSize.z / 1.5), 0.04) * 0.07;
      r *= 1.0 - step(0.86, feGHash(floor(world.xz / 2.3) + vec2(7.0))) * 0.08;
      r *= mix(0.72, 1.0, smoothstep(0.3, 0.75, edge));
      if (kind > 8.5) {
        vec2 p = vec2(vLocal.x * vSize.x, vLocal.z * vSize.z + vSize.z * 0.18);
        float rr = length(p);
        float hx = abs(p.x);
        float hz = abs(p.y);
        float mark = max(step(abs(rr - 3.0), 0.16), max(step(abs(hx - 0.75), 0.17) * step(hz, 1.2), step(hx, 0.75) * step(hz, 0.15)));
        r = mix(r, mix(vec3(0.24, 0.26, 0.28), vec3(0.95), mark), step(rr, 3.4));
      }
      outC = mix(r, wall * 1.05, step(edge, 0.3));
    }
    done = 1.0;
  } else if (n.y < -0.5) {
    outC = wall * 0.5;
    done = 1.0;
  }

  if (done < 0.5) {
    bool front = n.z > 0.5;
    bool back = n.z < -0.5;
    float width = abs(n.z) > 0.5 ? vSize.x : vSize.z;
    float u = (abs(n.z) > 0.5 ? vLocal.x * sign(n.z) : -vLocal.z * sign(n.x)) * width;
    float v = h;
    vec3 c = wall * (feGNoise(world.xz * 1.3 + vec2(world.y), tex) * 0.06 + 0.94);
    if (kind > 5.5 && kind < 6.5) {
      float plank = fract(vLocal.z * vSize.z / 0.32);
      outC = wall * (feGHash(vec2(floor(vLocal.z * vSize.z / 0.32), 3.0)) * 0.18 + 0.82) * (step(0.1, plank) * 0.15 + 0.85);
    } else {
      vec4 winSt = vec4(0.0);
      vec2 gLocal = vec2(0.0);
      float glass = 0.0;
      float door = 0.0;
      float idx = 0.0;
      vec3 trim = (wall.x + wall.y + wall.z) * 0.333 > 0.92 ? min(roofC * 1.15, vec3(1.0)) : vec3(0.95, 0.94, 0.9);
      vec3 doorC = feIWAccent(fract(seed * 23.7), roofC, ${cFlag});
      float halfW = width * 0.5;

      if (kind < 0.5) {
        float sid = fract(seed * 37.0);
        bool isLog = ${cFlag} > 0.5 && sid < 0.45;
        if (${cFlag} > 0.5) {
          if (isLog) { c = feIWLogs(world.y, seed); }
          if (sid >= 0.45 && sid < 0.6) { sid = 0.7; }
        }
        if (!isLog) {
          if (sid < 0.6) {
            float f = fract(v / 0.2);
            c *= (f * 0.04 + 0.96) * (1.0 - smoothstep(0.8, 1.0, f) * 0.13);
          } else if (sid < 0.85) {
            float b = abs(fract(u / 0.6) - 0.5) * 0.6;
            c *= 1.0 + step(b, 0.035) * 0.07 - step(0.035, b) * step(b, 0.06) * 0.08;
          } else {
            float row = floor(v / 0.24);
            float t = u / 0.22 + row * 0.5;
            c *= (feGHash(vec2(floor(t), row)) * 0.08 + 0.92) * (1.0 - step(0.85, fract(v / 0.24)) * 0.12 - step(fract(t), 0.06) * 0.08);
          }
        }
        float shutters = step(fract(seed * 11.3), 0.55);
        c *= 1.0 - smoothstep(vSize.y - 0.7, vSize.y - 0.2, v) * 0.18;
        c = mix(c, trim, max(step(halfW - 0.14, abs(u)), step(vSize.y - 0.2, v)));
        if (v < 0.45) {
          if (${cFlag} > 0.5) {
            float st = feGHash(floor(vec2(u / 0.5 + step(0.22, v) * 0.5, v / 0.22)));
            c = vec3(0.5, 0.49, 0.46) * (st * 0.35 + 0.75) * (1.0 - step(fract(v / 0.22), 0.12) * 0.3);
          } else {
            float lat = max(step(fract((u + v) / 0.2), 0.25), step(fract((u - v) / 0.2), 0.25));
            c = mix(vec3(0.07), trim * 0.8, max(lat, step(0.38, v)));
          }
        }
        if (front) {
          door = step(abs(u), 0.48) * step(abs(v - 1.1), 1.05);
          winSt.y = step(abs(u), 0.58) * step(abs(v - 1.15), 1.15) - door;
          mat2x4 r = feIWAddWin(u, v, width * -0.28, 1.6, 0.55, 0.55, 1.0, shutters, winSt, gLocal);
          winSt = r[0]; gLocal = r[1].xy;
          r = feIWAddWin(u, v, width * 0.28, 1.6, 0.55, 0.55, 1.0, shutters, winSt, gLocal);
          winSt = r[0]; gLocal = r[1].xy;
          idx = step(0.0, u);
        } else {
          float cell = floor(u / 3.0 + 0.5);
          if (abs(u) < halfW - 1.0) {
            mat2x4 r = feIWAddWin(fract(u / 3.0 + 0.5) * 3.0 - 1.5, v, 0.0, 1.6, 0.42, 0.5, 1.0, 0.0, winSt, gLocal);
            winSt = r[0]; gLocal = r[1].xy;
          }
          idx = cell + (back ? 10.0 : 20.0) + n.x * 5.0;
        }
      } else if (kind < 1.5 || (kind > 3.5 && kind < 4.5)) {
        if (${cFlag} > 0.5) {
          float bb = abs(fract(u / 0.5) - 0.5) * 0.5;
          c *= (feGHash(vec2(floor(u / 0.5), 4.0)) * 0.08 + 0.92) * (1.0 + step(bb, 0.03) * 0.06 - step(0.03, bb) * step(bb, 0.05) * 0.08);
        } else {
          c *= feGNoise(vec2(u, v) * 5.0, tex) * 0.08 + 0.95;
        }
        c = mix(c, trim, step(vSize.y - 0.4, v));
        c *= 1.0 - step(abs(v - vSize.y + 0.44), 0.04) * 0.2;
        if (front) {
          float bay = fract(u / 3.2 + 0.5);
          glass = step(0.07, bay) * step(bay, 0.93) * step(0.35, v) * step(v, 2.8) * step(abs(u), halfW - 0.5);
          glass *= 1.0 - step(abs(v - 2.2), 0.03);
          door = step(abs(u), 0.75) * step(abs(v - 1.15), 1.15);
          float awning = step(2.9, v) * step(v, 3.3) * step(abs(u), halfW - 0.3);
          c = mix(c, mix(roofC, vec3(0.95), step(0.5, fract(u / 0.9))) * (1.0 - step(3.22, v) * 0.25), awning);
          if (kind > 3.5) {
            door = step(abs(u), 2.2) * step(abs(v - 1.8), 1.8);
            glass = 0.0;
            doorC = wall * (step(0.5, fract(v / 0.3)) * 0.1 + 0.75);
          }
        } else if (back) {
          door = step(abs(u - halfW * 0.45), 0.5) * step(abs(v - 1.05), 1.05);
          doorC = vec3(0.45, 0.47, 0.5);
        } else {
          if (abs(u) < halfW - 1.5) {
            mat2x4 r = feIWAddWin(fract(u / 4.0 + 0.5) * 4.0 - 2.0, v, 0.0, 1.9, 0.45, 0.5, 1.0, 0.0, winSt, gLocal);
            winSt = r[0]; gLocal = r[1].xy;
          }
          idx = floor(u / 4.0) + 30.0;
        }
      } else if (kind < 2.5) {
        c *= feGNoise(vec2(u, v) * 5.0, tex) * 0.08 + 0.95;
        float floorV = step(3.3, v);
        float lv = v - floorV * 3.3;
        float bay = fract(u / 3.6 + 0.5) * 3.6 - 1.8;
        doorC = feIWAccent(fract(seed * 23.7 + 0.3), roofC, ${cFlag});
        if (front) {
          if (abs(u) < halfW - 0.8) {
            door = step(abs(bay + 0.9), 0.45) * step(abs(lv - 1.0), 1.0);
            mat2x4 r = feIWAddWin(bay, lv, 0.6, 1.5, 0.55, 0.45, 0.0, 0.0, winSt, gLocal);
            winSt = r[0]; gLocal = r[1].xy;
          }
          idx = floor(u / 3.6 + 0.5) + floorV * 40.0;
          c = mix(c, vec3(0.85), step(abs(v - 3.25), 0.12));
          float rail = max(step(abs(v - 4.2), 0.04), step(fract(u / 0.16), 0.22) * step(3.37, v) * step(v, 4.2));
          c = mix(c, trim, rail);
          door *= 1.0 - rail;
          winSt.x *= 1.0 - rail;
          winSt.y *= 1.0 - rail;
        } else {
          if (back) {
            mat2x4 r = feIWAddWin(bay, lv, 0.0, 1.65, 0.55, 0.42, 1.0, 0.0, winSt, gLocal);
            winSt = r[0]; gLocal = r[1].xy;
          }
          idx = floor(u / 3.6 + 0.5) + floorV * 40.0 + 80.0;
        }
      } else if ((kind > 6.5 && kind < 7.5) || kind > 8.5) {
        c *= 1.0 - step(fract(v / 1.4), 0.03) * 0.06 - step(fract(u / 2.4), 0.02) * 0.05;
        float band = step(abs(v - 3.35), 0.22);
        c = mix(c, kind > 8.5 ? vec3(0.72, 0.08, 0.1) : vec3(0.1, 0.22, 0.55), band);
        trim = vec3(0.32, 0.34, 0.37);
        if (front) {
          glass = step(abs(u), 1.1) * step(abs(v - 1.2), 1.2) * (1.0 - step(abs(u), 0.03));
          if (abs(u) > 1.9 && abs(u) < halfW - 0.9) {
            mat2x4 r = feIWAddWin(fract(u / 3.0 + 0.5) * 3.0 - 1.5, v, 0.0, 1.6, 1.2, 0.55, 0.0, 0.0, winSt, gLocal);
            winSt = r[0]; gLocal = r[1].xy;
          }
          idx = floor(u / 3.0 + 0.5) + 50.0;
        } else {
          if (!back && abs(u) < halfW - 1.0) {
            mat2x4 r = feIWAddWin(fract(u / 3.0 + 0.5) * 3.0 - 1.5, v, 0.0, 1.7, 1.0, 0.45, 0.0, 0.0, winSt, gLocal);
            winSt = r[0]; gLocal = r[1].xy;
          }
          idx = floor(u / 3.0 + 0.5) + 60.0 + n.x * 5.0;
        }
      } else if (kind < 3.5) {
        c *= step(0.5, fract(u / 0.12)) * 0.06 + 0.94;
        c = mix(c, roofC, step(abs(v - 1.6), 0.18) * 0.9);
        trim = vec3(0.78, 0.8, 0.82);
        doorC = c * 0.8;
        if (abs(n.x) > 0.5) {
          mat2x4 r = feIWAddWin(fract(u / 3.5 + 0.5) * 3.5 - 1.75, v, 0.0, 1.55, 0.6, 0.35, 0.0, 0.0, winSt, gLocal);
          winSt = r[0]; gLocal = r[1].xy;
          door = step(abs(u), 0.4) * step(abs(v - 1.0), 1.0) * step(0.0, n.x);
          idx = floor(u / 3.5 + 0.5) + n.x * 7.0;
        } else if (front) {
          mat2x4 r = feIWAddWin(u, v, 0.0, 1.55, 0.6, 0.4, 0.0, 0.0, winSt, gLocal);
          winSt = r[0]; gLocal = r[1].xy;
        }
      }

      if (${pFlag} > 0.5) {
        float start = kind == 2.0 ? 6.6 : 3.46;
        float row = floor((v - start) / 3.08);
        float rowBase = start + row * 3.08;
        float columns = max(1.0, floor(width / 3.15));
        float bay = (u / width + 0.5) * columns;
        float loc = (fract(bay) - 0.5) * (width / columns);
        if (v > start && rowBase + 2.44 < vSize.y) {
          float tall = v - rowBase;
          mat2x4 r = feIWAddWin(loc, tall, 0.0, 1.42, 0.98, 0.77, 1.0, 0.0, winSt, gLocal);
          winSt = r[0]; gLocal = r[1].xy;
          idx = floor(bay) + row * 41.0 + n.x * 15.0;
          c *= mix(0.68, 1.0, smoothstep(0.0, 0.23, tall));
        }
        c *= smoothstep(0.0, 1.28, v) * 0.34 + 0.66;
        c *= smoothstep(0.0, 0.66, vSize.y - v) * 0.29 + 0.71;
        masonry = 1.0 - max(max(winSt.x, glass), max(winSt.y, door));
      }

      if (kind > 0.5) {
        c *= 1.0 - (1.0 - smoothstep(0.25, 0.35, v)) * 0.18;
      }
      c = mix(c, trim, winSt.y);
      c = mix(c, feIWAccent(fract(seed * 5.1 + 0.6), roofC, ${cFlag}) * (step(0.5, fract(v / 0.09)) * 0.15 + 0.85), winSt.z * (1.0 - winSt.y));
      float doorIn = door * (1.0 - glass);
      c = mix(c, doorC * (step(0.5, fract(v / 0.7)) * 0.08 + 0.92), doorIn);
      float wid = feGHash(vec2(idx, kind) + seedOff);
      float lit = step(wid, (1.0 - late) * 0.5 + 0.25);
      float upv = gLocal.y * 0.5 + 0.5;
      vec3 paneC = mix(vec3(0.1, 0.14, 0.19), skyTint * 0.75, (upv * 0.35 + 0.2) * (1.0 - night));
      paneC += step(fract((u * 0.6 + v * 0.9) / 2.3), 0.09) * 0.16 * (1.0 - night);
      float blind = step(feGHash(vec2(idx, kind + 3.0) + seedOff), 0.35) * step(1.0 - feGHash(vec2(idx, 5.0) + seedOff) * 0.7, upv) * winSt.x;
      vec3 slats = vec3(0.84, 0.8, 0.72) * (step(0.5, fract(v / 0.06)) * 0.15 + 0.85);
      c = mix(c, paneC, max(winSt.x, glass));
      c = mix(c, slats * mix(1.0, 0.25, night), blind);
      vec3 lamp = feGHash(vec2(idx, kind + 7.0) + seedOff) > 0.82 ? vec3(0.45, 0.62, 1.0) : mix(vec3(1.0, 0.68, 0.34), vec3(1.0, 0.85, 0.6), feGHash(vec2(idx, 11.0) + seedOff));
      float curtain = step(feGHash(vec2(idx, 13.0) + seedOff), 0.6) * step(0.55, abs(gLocal.x));
      float gGain = ${pFlag} > 0.5 ? 0.42 : 0.9;
      vec3 gTint = ${pFlag} > 0.5 ? vec3(0.34, 0.21, 0.12) : vec3(0.9, 0.95, 1.0);
      glowOut += winSt.x * lit * lamp * night * gGain * (1.0 - curtain * 0.6) * mix(1.0, step(0.5, fract(v / 0.06)) * 0.45 + 0.55, blind);
      glowOut += glass * gTint * (night * 0.85 + 0.15) * 0.5 * (feGHash(vec2(floor(u / 3.2), 9.0) + seedOff) * 0.4 + 0.6);
      outC = c;
    }
  }

  float bounce = (1.0 - smoothstep(0.3, 4.8, world.y)) * (1.0 - night);
  vec3 col = outC * feGCloudShade(world.xz, night, wetness, sunDir, cloudShape, cloudPlane, flyer, tex) + vec3(0.055, 0.034, 0.016) * bounce;
  if (${cFlag} > 0.5) {
    float k = smoothstep(0.3, 0.7, snowUp) * clamp(snowU * 1.5 - 0.1, 0.0, 1.0);
    col = mix(col, vec3(0.6, 0.62, 0.66) * (feGNoise(world.xz * 0.7, tex) * 0.1 + 0.92), k);
  }
  return mat4(vec4(col, 1.0), vec4(glowOut, masonry), vec4(0.0), vec4(0.0));
}
`, [...GLSL_PRELUDE_FNS, ...fnHelpers]);
}

const VARIANTS = new Map<number, { w: (...a: N[]) => N; g: (...a: N[]) => N }>();
function getVariant(country: boolean, port: boolean) {
  const key = 2300 + (country ? 2 : 0) + (port ? 1 : 0);
  let v = VARIANTS.get(key);
  if (!v) {
    v = { w: buildWgsl(country, port), g: buildGlsl(country, port) };
    VARIANTS.set(key, v);
  }
  return { key, ...v };
}

export function islandWallNative(
  country: boolean, port: boolean,
  boxV: N, roofC: N, wall: N, vLocal: N, vLocalN: N, vSize: N, world: N, snowUp: N,
): N {
  const { key, w, g } = getVariant(country, port);
  return new DualNativeNode(key, 'mat4', w, g, [
    boxV, roofC, wall, vLocal, vLocalN, vSize, world,
    snowUp, worldLight.time, worldLight.night, worldLight.late, worldLight.skyTint,
    islandEnv.snow, islandEnv.wetness, islandEnv.sunDir, islandEnv.cloudShape, islandEnv.cloudPlane, islandFlyer,
    worldLight.noise,
  ]);
}
