import { Vector3 as V, Quaternion as Q } from 'three/webgpu';
import type { Steps } from '../../core/steps';
import type { TreeRecipe, TreeShape, Limb, Sprig } from './grow';
import { development, child } from './years';
import { family, type Kind } from './kinds';

const up = new V(0, 1, 0);
const radial = (a: number) => new V(Math.cos(a), 0, Math.sin(a));
const golden = 2.39996323;
/** Puts the rings of a stem closer together towards its end, so that a round or narrow top keeps its form with few. */
const late = (t: number) => 1 - (1 - t) ** 1.6;

// Construct in fractions of final height. Parallel transport the ring frame around
// elbows so ribs and the bark seam follow the bend rather than rotating in place.
export function* growKind(
  preset: Kind,
  recipe: TreeRecipe,
  stream: (n: number) => () => number,
): Steps<TreeShape> {
  const limbs: Limb[] = [],
    sprigs: Sprig[] = [];
  const stage = development(recipe),
    height = recipe.height * recipe.age * stage.height;
  const type = family(preset),
    palm = type === 'frond',
    cactus = type === 'cactus',
    cane = type === 'cane';
  const willow = preset === 'weeping_willow',
    column = preset === 'lombardy_poplar' || preset === 'cypress',
    flat = preset === 'umbrella_acacia',
    fat = preset === 'baobab';
  const at = (n: number) => stream(recipe.seed ^ Math.imul(n + 91, 0x79a3b1));
  const phase = at(0)() * Math.PI * 2;
  function curve(n: number, fn: (t: number) => V) {
    return Array.from({ length: n + 1 }, (_, i) => fn(i / n));
  }
  function stem(
    order: number,
    path: V[],
    radius: (t: number) => number,
    ribs = 0,
    squash = 1,
    id = limbs.length + 1,
    dead = false,
  ) {
    const q = new Q(),
      dir = up.clone();
    const sections = path.map((point, i) => {
      const t = i / (path.length - 1);
      const tangent = path[Math.min(path.length - 1, i + 1)]
        .clone()
        .sub(path[Math.max(0, i - 1)])
        .normalize();
      q.premultiply(new Q().setFromUnitVectors(dir, tangent));
      dir.copy(tangent);
      const rotation = q.clone().multiply(new Q().setFromAxisAngle(up, t * recipe.twist * 4));
      return { point: point.clone(), rotation, radius: radius(t) };
    });
    limbs.push({ id, dead, order, sections, sides: ribs ? 2 * ribs : order ? 6 : 14, ribs, flat: squash });
  }
  function cluster(p: V, id: number, width: number, count: number) {
    const r = at(id);
    for (let j = 0; j < Math.round(count * (cactus ? recipe.flowers : recipe.leaves)); j++) {
      const d = radial(r() * Math.PI * 2);
      d.y = r() * 2 - 1;
      d.normalize();
      const point = p.clone().addScaledVector(d, width * Math.cbrt(r()));
      const rotation = new Q().setFromUnitVectors(up, d).multiply(new Q().setFromAxisAngle(up, r() * 6.28));
      sprigs.push({ point, rotation, size: stage.leafScale * width * (0.6 + 0.6 * r()) });
    }
  }
  function ribbon(path: V[], angle: number, size: number, dry = false) {
    sprigs.push({
      point: path[0],
      rotation: new Q().setFromAxisAngle(up, -angle + Math.PI / 2),
      size,
      ribbon: path,
      dry,
    });
  }
  if (palm) {
    const coconut = preset === 'coconut_palm',
      fan = preset === 'fan_palm';
    // Ground rosette, then an exposed stem. The crown already has long
    // fronds before a young palm begins gaining trunk height.
    const rise = Math.min(1, Math.max(0, (recipe.years - 5) / 15));
    const exposed = rise * (2 - rise);
    const trunk = curve(26, (i) => {
      const t = late(i);
      return radial(phase)
        .multiplyScalar(exposed * (coconut ? 0.18 : 0.032) * Math.sin(t * 1.91))
        .setY((0.012 + 0.808 * exposed) * t);
    });
    // Slimmer under the crown, where it closes to a bud between the fronds.
    stem(0, trunk, (i) => {
      const t = late(i);
      return (
        (coconut ? 0.012 : 0.019) *
        (1 + 0.5 * Math.exp(-24 * t) - 0.2 * t) *
        (1 - 0.75 * t ** 24) *
        (1 - (1 - exposed) * 0.86 * t)
      );
    });
    const crown = trunk.at(-1)!;
    const count = Math.round(recipe.fronds * recipe.leaves * (0.33 + 0.67 * stage.t));
    for (let i = 0; i < count; i++) {
      const r = at(i + 1),
        a = phase + i * golden + r() * 0.16,
        dir = radial(a);
      const f = i / count;
      const skirt = f >= 1 - recipe.skirt * exposed;
      const date = preset === 'date_palm';
      const mature =
        (skirt ? (date ? 0.355 : 0.24) : fan ? 0.22 : 0.32) * (skirt ? 0.76 + 0.51 * r() : 0.83 + 0.26 * r());
      const l = exposed * mature + (1 - exposed) * (0.54 + 0.16 * r());
      // Integrate the tangent to keep the rachis long as the tip folds
      // under the crown. The oldest date leaves start at different heights.
      const path = [crown.clone()];
      const hanging = skirt && date;
      const root = hanging ? 1.21 + 0.63 * r() : skirt ? 1.65 + f * 0.53 : 0.18 + f * 1.34;
      const bend = hanging ? 1.12 + 0.69 * r() : skirt ? 0.94 : fan ? 0.42 : 1.7;
      if (hanging) path[0].y -= 0.04 * r() * exposed;
      for (let j = 1; j <= 20; j++) {
        const t = (j - 0.5) / 20;
        const theta =
          exposed * (root + t * recipe.arch * bend) + (1 - exposed) * (0.09 + 0.92 * f + t * recipe.arch * 0.56);
        const p = path[j - 1]
          .clone()
          .addScaledVector(dir, (Math.sin(theta) * l) / 20)
          .addScaledVector(up, (Math.cos(theta) * l) / 20);
        p.y = Math.max(0.008, p.y);
        path.push(p);
      }
      ribbon(path, a, (fan ? 0.165 : skirt ? 0.076 : 0.114) * (1 + 1.19 * (1 - exposed)), skirt);
    }
  } else if (cactus) {
    const barrel = preset === 'barrel_cactus',
      pear = preset === 'prickly_pear';
    // A cactus flowers once it is well grown.
    const flower = (p: V, id: number) => {
      if (stage.t > 0.28) cluster(p, id, 0.015, 3);
    };
    if (pear) {
      const pads = [{ base: new V(), a: phase, tilt: 0, l: 0.31, depth: 0 }];
      for (let i = 0; i < pads.length; i++) {
        const { base, a, tilt, l, depth } = pads[i],
          r = at(i + 1);
        const v = radial(a).multiplyScalar(Math.sin(tilt)).setY(Math.cos(tilt));
        const path = curve(12, (t) => base.clone().addScaledVector(v, l * t));
        stem(depth, path, (t) => l * (0.025 + 0.29 * Math.pow(Math.sin(t * Math.PI), 0.64)), 0, 0.26);
        if (depth < Math.ceil(3 * stage.t)) {
          for (const sign of [-1, 1]) {
            if (depth > 1 && r() < 0.34) continue;
            pads.push({
              base: path[10].clone().addScaledVector(radial(a), sign * l * 0.11),
              a: a + (r() - 0.5) * 0.82,
              tilt: sign * (0.22 + r() * 0.69) + tilt * 0.36,
              l: l * (0.8 + 0.17 * r()),
              depth: depth + 1,
            });
          }
        } else flower(path[12], i + 30);
      }
    } else {
      const ribs = recipe.ribs;
      stem(
        0,
        curve(barrel ? 32 : 24, (t) => new V(0, barrel ? t : late(t), 0)),
        (i) => {
          if (barrel) return 0.017 + 0.4 * Math.pow(Math.sin(Math.PI * i), 0.42);
          const t = late(i);
          return 0.04 * (1 + 0.16 * Math.exp(-9 * t) - 0.12 * t) * Math.sqrt(Math.max(0.001, 1 - t ** 42));
        },
        ribs,
      );
      if (!barrel)
        for (let i = 0; i < Math.max(0, Math.ceil(((recipe.years - 59) * recipe.arms) / 41)); i++) {
          const r = at(i + 1),
            a = phase + i * golden,
            dir = radial(a),
            h = 0.28 + (i * 0.45) / recipe.arms + r() * 0.06;
          const growth = Math.min(1, (recipe.years - 58 - (i * 41) / recipe.arms) / 10),
            reach = (0.13 + 0.095 * r()) * growth;
          const path = curve(15, (i) => {
            const t = late(i);
            const elbow = Math.min(1, t * 2) * Math.PI * 0.5;
            return dir
              .clone()
              .multiplyScalar(reach * Math.sin(elbow))
              .setY(h + growth * (0.12 * (1 - Math.cos(elbow)) + 0.34 * Math.max(0, t - 0.5)));
          });
          stem(1, path, (t) => 0.031 * Math.sqrt(Math.max(0.001, 1 - late(t) ** 22)), ribs);
          flower(path[15], 40 + i);
        }
      for (let j = 0; j < (barrel ? 9 : 1); j++)
        flower(
          radial(j * 0.698)
            .multiplyScalar(barrel ? 0.132 : 0)
            .setY(0.989),
          90 + j,
        );
    }
  } else if (cane) {
    for (let i = 0; i < Math.ceil(stage.t * 9); i++) {
      const r = at(i + 1),
        a = phase + i * golden,
        h = i ? 0.69 + 0.31 * r() : 1;
      const path = curve(16, (t) =>
        radial(a)
          .multiplyScalar(i ? 0.042 + 0.13 * t * t : 0.01 * t)
          .setY(h * t),
      );
      stem(0, path, (t) => 0.008 * (1 - 0.79 * t));
      for (let j = 6; j <= 16; j++) {
        const p = path[j].clone().addScaledVector(radial(a + j * golden), 0.065);
        cluster(p, 70 + i * 20 + j, 0.044, 13);
      }
      yield 'canes';
    }
  } else {
    // A young column keeps its low shoots. Give the short leader enough
    // axils to overlap even when it has very little secondary branching.
    // Lateral shoots fill the space below the leader before secondary
    // branches take over. Let a birch keep a taller, narrower crown than a cherry.
    const birch = preset === 'birch',
      cherry = preset === 'cherry_blossom';
    const youth = willow || birch || cherry ? Math.max(0, 1 - stage.t / 0.62) : 0;
    const flush = Math.min(1, (recipe.years - 1) / 4);
    const buds = Math.max(stage.limbs, column ? 0.84 : youth ? (willow ? 0.48 : 0.56) * flush : 0);
    const count = Math.max(1, Math.ceil(buds * recipe.limbs));
    const trunk = curve(18, (t) =>
      radial(phase)
        .multiplyScalar((column ? 0.012 : 0.044) * Math.sin(t * 2.8))
        .setY((column ? 1 : flat ? 0.54 : 0.62) * t),
    );
    stem(
      0,
      trunk,
      (t) => (fat ? 0.124 : column ? 0.015 : 0.033) * (0.94 + 0.27 * Math.exp(-t * 23) - (fat ? 0.37 : 0.89) * t),
    );
    // The leader of a young tree stands above its few boughs, and has leaves of its own.
    if (!column && stage.limbs < 1) cluster(trunk[18].clone(), 800, 0.06, 14);
    for (let i = 0; i < count; i++) {
      const r = at(i + 1),
        a = phase + golden * i + r() * 0.32,
        dir = radial(a);
      const f = (i * 0.754877666 + 0.43) % 1;
      const root = 18 * (recipe.bare * (0.33 + 0.67 * stage.t) * (1 - f) + f);
      const base = trunk[Math.floor(root)].clone().lerp(trunk[Math.ceil(root)], root % 1);
      const id = child(1, i),
        dead = stage.old > at(id)() * 0.9 + 0.17 && i % 5 === 0;
      // The highest boughs of a willow stand up and close the crown above its trunk.
      const upright = willow ? f ** 3 : 0;
      const spread =
        (column
          ? (preset === 'cypress' ? 0.1 : 0.082) * (1 - f ** 2)
          : flat
            ? 0.55
            : fat
              ? 0.36
              : willow
                ? 0.335
                : 0.31) *
        (0.91 + recipe.irregularity * 0.76 * (r() - 0.5)) *
        (1 - 0.62 * upright) *
        (1 + youth * (cherry ? 0.22 : birch ? -0.23 * f : 0.07));
      const rise = upright * 0.12 + (column ? 0.26 * (1 - f) : flat ? 0.22 + (1 - f) * 0.18 : 0.19 + r() * 0.2);
      const tilt = ((recipe.angle - (column ? 17 : flat ? 68 : 45)) * Math.PI) / 180;
      const path = curve(9, (t) =>
        base
          .clone()
          .addScaledVector(
            dir,
            (spread * Math.cos(tilt) + rise * Math.sin(tilt)) *
              (1 + stage.old * 0.18 * Math.sin(5 * t + i)) *
              (flat ? t : t * (1.39 - 0.39 * t)),
          )
          .addScaledVector(
            up,
            (rise * Math.cos(tilt) - spread * Math.sin(tilt)) * (column ? t * t : flat ? 1 - (1 - t) ** 2 : t) -
              recipe.droop * t * t * 0.43,
          ),
      );
      stem(1, path, (t) => (fat ? 0.035 : column ? 0.005 : 0.014) * (1 - 0.9 * t), 0, 1, id, dead);
      for (let j = 0; j < Math.ceil((column ? 4 : 7) * buds); j++) {
        // A young bough has few twigs. They begin at its end, which would be a bare spike otherwise.
        const start = path[column ? 4 + j : 9 - (j % 6)],
          angle = a + (r() - 0.5) * 3.3;
        const width = column ? 0.036 : flat ? 0.164 : 0.109 * (1 - 0.29 * youth);
        const tip = start
          .clone()
          .addScaledVector(radial(angle), width * (0.5 + 0.65 * r()))
          .addScaledVector(up, (flat ? 0.05 : column ? 0.024 : 0.1) * r());
        if (!column && stage.t > 0.1)
          stem(
            2,
            [start, tip],
            (t) => (fat ? 0.01 : willow ? 0.005 : 0.0035) * (1 - (willow ? 0.6 : 0.88) * t),
            0,
            1,
            child(id, j),
            dead,
          );
        if (dead) continue;
        if (willow) {
          const length = (0.27 + r() * 0.32) * (1 - 0.32 * youth),
            tipDir = radial(angle);
          for (let k = 0; k < 3; k++) {
            // The strands of a low bough end above the ground.
            const fall = Math.min(length * (0.51 + r() * 0.68), tip.y * (0.9 - 0.07 * k));
            if (recipe.leaves > 0)
              ribbon(
                curve(10, (t) =>
                  tip
                    .clone()
                    .addScaledVector(tipDir, (0.04 + 0.023 * k) * (1 - Math.exp(-t * 7)))
                    .addScaledVector(up, -fall * t),
                ),
                angle + k * 1.04,
                0.086,
              );
          }
          cluster(tip, 900 + i * 10 + j, 0.03, 5);
        } else
          cluster(
            tip,
            900 + i * 10 + j,
            column ? 0.033 : flat ? 0.06 : fat ? 0.048 : 0.079 * (1 - 0.22 * youth),
            column ? 8 : Math.round(17 - 6 * youth),
          );
      }
      yield 'crown';
    }
  }
  const place = (p: V) => {
    p.x *= height * recipe.spread * (palm || cactus ? 1 : stage.width);
    p.z *= height * recipe.spread * (palm || cactus ? 1 : stage.width);
    p.y = Math.max(0.001, p.y * height);
    p.x += p.y * Math.tan(recipe.lean);
  };
  for (const limb of limbs)
    for (const s of limb.sections) {
      place(s.point);
      s.radius *=
        height * (cactus ? 1 : stage.girth) * (fat ? 0.11 + 0.89 * Math.min(1, recipe.years / 48) ** 1.65 : 1);
    }
  for (const sprig of sprigs) {
    if (sprig.ribbon) for (const p of sprig.ribbon) place(p);
    else place(sprig.point);
    sprig.size *= height;
  }
  return {
    recipe,
    height,
    limbs,
    sprigs,
    evergreen: palm || cane || cactus || preset === 'cypress',
    bark: preset === 'birch' ? 'birch' : column ? 'spruce' : flat ? 'maple' : 'oak',
  };
}
