// Read back the saved tracks, including samples between keys. Distances in centimetres.
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { openGlb } from './binary.mjs';
import { rig, position, player, turn } from './move-file.mjs';
import { palm, rim, speed, steering, transfer, wheelWeight } from './carry.mjs';

const [input, output, reference] = process.argv.slice(2);
const before = openGlb(input), worker = openGlb(output), playerFile = openGlb(reference);
const old = before.doc.animations ?? [];
for (const key of ['skins', 'meshes', 'materials', 'nodes', 'images']) assert.deepEqual(worker.doc[key], JSON.parse(JSON.stringify(before.doc[key])));
assert.deepEqual(worker.doc.animations.slice(0, old.length), old);
const extra = worker.doc.animations.slice(old.length);
assert.deepEqual(extra.map(a => a.name), playerFile.doc.animations.map(a => a.name));
const bind = rig(worker), source = rig(playerFile);
const { ratio } = transfer(source, bind);
const round = m => (m * 100).toFixed(2);
const nameList = new Set(extra.map(a => a.name));
assert.equal(nameList.size, extra.length);
for (const a of openGlb('examples/public/assets/curbside/player.glb').doc.animations) assert(nameList.has(a.name));
for (const name of ['Swim','Tread','HaulOut','Steer','Escort','Sit','FilmLowLeft','FilmRight','BoardLeft','ExitRight'])
  assert(nameList.has(name), name);
console.log('move,foot slide cm,floor error cm,hand error cm');
for (const [index, a] of extra.entries()) {
  const { name } = a, after = rig(worker), original = rig(playerFile);
  const clip = after.clip(a), ref = original.clip(playerFile.doc.animations[index]);
  assert.equal(clip.duration, ref.duration);
  const at = player(after.root, clip), from = player(original.root, ref);
  assert.equal(clip.tracks.length, /^(Punch|Uppercut|Aim|Shoot|Sit|Steer|Film|Board|Exit)/.test(name) ? 42 : 18);
  for (const track of clip.tracks) {
    assert(track.validate());
    assert(track.values.every(Number.isFinite));
    if (track.name.endsWith('.position')) assert.equal(track.name, 'pelvis.position');
    else for (let i = 0; i < track.values.length; i += 4)
      assert(Math.abs(Math.hypot(...track.values.subarray(i, i+4)) - 1) < 1e-5);
  }
  let slide = -1, gap = -1, miss = -1;
  const steps = (clip.tracks.find(t => t.name === 'pelvis.position').times.length - 1) * 2 || Math.ceil(clip.duration * 120);
  for (const [side, offset] of [['L', 0], ['R', 0.5]]) {
    const bone = 'foot_' + side.toLowerCase();
    const ankle = bind.bone(bone), height = position(ankle).y;
    const inverse = turn(ankle).invert();
    let anchor;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps, t = u * clip.duration;
      at(t);
      from(t);
      const got = position(after.bone('pelvis')).sub(position(bind.bone('pelvis')));
      const want = position(original.bone('hips')).sub(position(source.bone('hips'))).multiplyScalar(ratio);
      // The player rotates a root offset while GLB linearly interpolates the carried pelvis.
      const error = Math.hypot(got.x - want.x, got.z - want.z);
      assert(error < (i % 2 === 0 ? 1e-5 : 0.004), name + ' hip path');
      assert(Math.abs(got.y - want.y) < 0.076, name + ' hip height');
      if (name === 'Swim' || name === 'Tread') assert(position(after.bone('pelvis')).y < 0);
      if (wheelWeight(name, u) === 1) {
        const aim = rim(side, steering(name, u), name.includes('Low'));
        miss = Math.max(miss, position(palm(after, side)).distanceTo(aim));
      }
      const pace = speed(name) * ratio, phase = (u + offset) % 1;
      const planted = pace ? phase <= (name === 'Run' ? 0.3 : 0.6) : /^(Idle|Aim|Shoot)/.test(name);
      if (!planted) { anchor = undefined; continue; }
      const foot = after.bone(bone), q = turn(foot).multiply(inverse);
      const contact = z => new Vector3(0, -height, z).applyQuaternion(q).add(position(foot));
      const heel = contact(-0.06), toe = contact(0.18);
      const p = !pace || heel.y < toe.y ? heel : toe;
      gap = Math.max(gap, Math.abs(p.y));
      // Swap support at the ball, compare the equivalent flat ankle against its first ground position.
      p.z += pace * t - (p === heel ? -0.06 : 0.18);
      p.y = 0;
      anchor ??= p;
      slide = Math.max(slide, anchor.distanceTo(p));
    }
  }
  assert(slide < 0.005, name + ' planted foot slipped by ' + round(slide) + ' cm');
  assert(gap < 0.008, name + ' sole missed floor by ' + round(gap) + ' cm');
  assert(miss < 0.001, name + ' missed wheel by ' + round(miss) + ' cm');
  if (slide >= 0 || miss >= 0) console.log([name, ...[slide, gap, miss].map(x => x < 0 ? '-' : round(x))].join(','));
}
console.log(extra.length, 'clips, length ratio', ratio.toFixed(5));
