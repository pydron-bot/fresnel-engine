import { Quaternion, Vector3 } from 'three';
import { position, turn } from './move-file.mjs';

const V = (x, y, z) => new Vector3(x, y, z);
const direction = (a, b) => position(b).sub(position(a)).normalize();
const arc = (a, b) => new Quaternion().setFromUnitVectors(a, b);
const distance = (a, b) => position(a).distanceTo(position(b));
const sign = side => side === 'L' ? 1 : -1;
const sides = ['L', 'R'];

function orient(b, world) {
  b.quaternion.copy(turn(b.parent).invert().multiply(world)).normalize();
}

// Project the pole perpendicular to the reach. Swing both bones without erasing twist.
function reach(a, b, c, end, pole) {
  const p = position(a), axis = end.clone().sub(p), l = distance(a, b), r = distance(b, c);
  const d = Math.max(Math.abs(l - r) + 1e-6, Math.min(l + r - 1e-6, axis.length()));
  if (axis.lengthSq() < 1e-12) return;
  axis.normalize();
  pole.addScaledVector(axis, -pole.dot(axis));
  if (pole.lengthSq() < 1e-10) return;
  const along = (l * l - r * r + d * d) / (2 * d);
  const joint = axis.clone().multiplyScalar(along).addScaledVector(pole.normalize(), Math.sqrt(Math.max(0, l*l - along*along)));
  orient(a, arc(direction(a, b), joint.normalize()).multiply(turn(a)));
  orient(b, arc(direction(b, c), p.addScaledVector(axis, d).sub(position(b)).normalize()).multiply(turn(b)));
}

// carCabin.ts, in the seat frame. The wheel centre is fixed even when the rider shifts.
export const wheel = { radius: 0.17, tip: 0.45, y: 0.83, z: 0.44 };
export function rim(side, angle, low = false) {
  const a = (side === 'L' ? 0 : Math.PI) + angle;
  const h = Math.sin(a) * wheel.radius;
  return V(Math.cos(a) * wheel.radius, wheel.y - (low ? 0.18 : 0) + h * Math.cos(wheel.tip), wheel.z + h * Math.sin(wheel.tip));
}

export const steering = (name, u) => name === 'Steer' ? 0.68 * Math.sin(2 * Math.PI * u) : 0;
export const driving = name => name === 'Steer' || name === 'Sit';
export const speed = name => name === 'Run' ? 5.5 : name === 'Walk' || name === 'Escort' ? 1.6 : 0;
export const palm = (model, side) => model.bone('middle_01_' + side.toLowerCase());

export function wheelWeight(name, u) {
  if (driving(name)) return 1;
  if (!/^(Film|Board|Exit)/.test(name)) return 0;
  const t = name.startsWith('Exit') ? 1 - u : u;
  const a = Math.max(0, Math.min(1, (t - 0.76) / 0.2));
  return a * a * (3 - 2 * a);
}

function drive(chain, side, angle, grip, low = false) {
  const [a, b, c] = chain;
  const goal = rim(side, angle, low), s = sign(side);
  const along = goal.clone().sub(position(a)).normalize();
  const q = turn(c);
  const at = grip ? position(grip) : position(c).add(V(0, -0.075, 0).applyQuaternion(q));
  const offset = at.sub(position(c));
  const end = arc(offset.clone().normalize(), along).multiply(q);
  reach(a, b, c, goal.addScaledVector(along, -offset.length()), V(s * 0.32, -1, -0.35));
  orient(c, end);
}

const column = [
  ['hips', 'pelvis'], ['spine', 'spine_01'], ['chest', 'spine_03'],
  ['neck', 'neck_01'], ['head', 'Head'],
];

export function transfer(src, dst) {
  const links = [], legs = [], arms = [];
  function link(a, b, align = new Quaternion()) {
    // In rest space the player has hanging arms but the worker holds a T pose.
    // Rotate a whole segment into the player's basis before applying the animated delta.
    const bind = turn(a).invert().multiply(align).multiply(turn(b));
    links.push({ a, b, bind });
  }
  for (const [from, to] of column) link(src.bone(from), dst.bone(to));
  const pelvis = dst.bone('pelvis'), hip = src.bone('hips');
  const home = position(pelvis), base = position(hip);
  for (const side of sides) {
    const suffix = '_' + side.toLowerCase();
    const from = names => names.map(n => src.bone(n + side));
    const to = names => names.map(n => dst.bone(n + suffix));
    const arm = from(['upperArm', 'lowerArm', 'hand']), sleeve = to(['upperarm', 'lowerarm', 'hand']);
    const finger = palm(dst, side);
    arms.push({ side, arm, sleeve, finger });
    const a = from(['thigh', 'shin', 'foot']), b = to(['thigh', 'calf', 'foot']);
    for (let i = 0; i < 3; i++) {
      link(arm[i], sleeve[i], arc(direction(sleeve[i], sleeve[i+1] ?? finger),
        i === 2 ? V(0, -1, 0) : direction(arm[i], arm[i+1])));
      link(a[i], b[i], i === 2 ? undefined : arc(direction(b[i], b[i+1]), direction(a[i], a[i+1])));
    }
    const length = ([x, y, z]) => distance(x, y) + distance(y, z);
    legs.push({ side, a, b, ratio: length(b) / length(a), ankle: position(b[2]), foot: position(a[2]) });
  }
  const ratio = (legs[0].ratio + legs[1].ratio) / 2;
  if (!(ratio > 0 && Number.isFinite(ratio))) throw Error('Invalid leg proportions');

  // The original has a single rigid hand. Bend the worker's fingers towards the palm.
  const fingers = [];
  for (const side of sides) {
    for (const digit of ['index', 'middle', 'ring', 'pinky']) {
      for (let joint = 1; joint <= 3; joint++) {
        const bone = dst.bone(digit + '_0' + joint + '_' + side.toLowerCase());
        const axis = V(0, 0, -sign(side)).applyQuaternion(turn(bone).invert());
        fingers.push({ bone, rest: bone.quaternion.clone(), axis, angle: [0, 0.93, 1.2, 0.64][joint] });
      }
    }
  }
  const anchors = new Map();
  function pose(name, u) {
    if (driving(name)) for (const { side, arm } of arms) drive(arm, side, steering(name, u));
    pelvis.position.copy(pelvis.parent.worldToLocal(position(hip).sub(base).multiplyScalar(ratio).add(home)));
    for (const { a, b, bind } of links) orient(b, turn(a).multiply(bind));
    // Keep a planted ankle in ground space, independent of hip sway or the extra spacing at the thighs.
    const feet = [];
    let drop = 0;
    for (const { a, b, side, ankle, foot } of legs) {
      const [thigh, shin, boot] = b;
      const end = position(a[2]).sub(foot).multiplyScalar(ratio).add(ankle);
      const q = turn(a[2]);
      const planted = /^(Idle|Aim|Shoot)/.test(name);
      if (planted) {
        if (!anchors.has(side)) anchors.set(side, { at: end.clone(), facing: turn(boot), q: q.clone() });
        const anchor = anchors.get(side);
        end.copy(anchor.at);
        q.copy(anchor.q);
        orient(boot, anchor.facing);
      }
      const phase = (u + (side === 'L' ? 0 : 0.5)) % 1;
      const gait = speed(name);
      const stance = name === 'Run' ? 0.3 : 0.6;
      const ground = !/^(Air|Swim|Tread|HaulOut|Overboard|Step|Fall|Down|GetUp|Arrested)/.test(name);
      if (ground) {
        // Rest-space points on the heel and the ball, in metres from the ankle.
        const heel = V(0, -ankle.y, -0.06).applyQuaternion(q);
        const toe = V(0, -ankle.y, 0.18).applyQuaternion(q);
        const contact = heel.y < toe.y ? heel : toe;
        end.y = Math.max(end.y, -contact.y);
        if (gait) {
          // Let go over the first part of the swing and meet the next strike continuously.
          const cycle = phase > 0.9 ? phase - 1 : phase;
          const hold = Math.max(0, 1 - 12 * Math.max(-cycle, cycle - stance, 0));
          const z = (stance * (name === 'Run' ? 0.38 : 0.4) - cycle) * gait * ratio * (name === 'Run' ? 0.625 : 1);
          end.y += hold * (-contact.y - end.y);
          end.z += hold * (ankle.z + z + (contact === heel ? -0.06 : 0.18) - contact.z - end.z);
        }
        const hipAt = position(thigh), l = distance(thigh, shin) + distance(shin, boot);
        const across = Math.hypot(end.x - hipAt.x, end.z - hipAt.z);
        if (end.y < hipAt.y && across < l)
          drop = Math.max(drop, hipAt.y - end.y - Math.sqrt(l * l - across * across));
      }
      feet.push({ thigh, shin, boot, end, facing: turn(boot), pole: V(0, 0, 1).applyQuaternion(turn(a[0])) });
    }
    if (drop > 0) pelvis.position.copy(pelvis.parent.worldToLocal(position(pelvis).sub(V(0, Math.min(drop, 0.075), 0))));
    const hold = wheelWeight(name, u);
    const curl = /^(Punch|Uppercut)/.test(name) ? Math.min(1, 7*u, 7*(1-u)) :
      /^(Aim|Shoot)/.test(name) ? 0.66 : hold * 0.86;
    for (const { bone, rest, axis, angle } of fingers) {
      bone.quaternion.copy(rest);
      if (curl) bone.rotateOnAxis(axis, curl * angle);
    }
    if (hold) {
      // Short upper arms need a little more bend through the back to reach across the rim.
      dst.bone('spine_01').rotateX((name.startsWith('Film') ? 0.38 : 0.13) * hold);
      for (const { side, sleeve, finger } of arms) {
        const before = sleeve.map(b => b.quaternion.clone());
        drive(sleeve, side, steering(name, u), finger, name.includes('Low'));
        sleeve.forEach((b, i) => b.quaternion.slerp(before[i], 1 - hold));
      }
    }
    for (const { thigh, shin, boot, end, facing, pole } of feet) {
      reach(thigh, shin, boot, end, pole);
      orient(boot, facing);
    }
  }
  return { pose, ratio, original: links.map(l => l.a), bones: links.map(l => l.b), fingers: fingers.map(f => f.bone) };
}
