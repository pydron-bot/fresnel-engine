/**
 * Gives a carved person with our skeleton (`ours.py`) every standard move of the engine's people, made for the length
 * of this person's own legs and arms, so that feet stand on the ground and hands meet.
 *
 *   npx vite-node scripts/lathe/moves.ts OUT.glb GAME.glb [only=Idle,Walk,Run] [cars]
 *
 * `cars`: also how Curbside's player gets into a car. The game makes those itself; here they are for looking at.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { buildHumanoidClips, HUMANOID_BONES, HUMANOID_PARENT, humanoidDims, type BodyPoint, type HumanoidBone, type HumanoidDims } from '../../src/assets/humanoid/index';
import { PEOPLE_RIDE_HIP, PEOPLE_RUN_SPEED, PEOPLE_WALK_SPEED } from '../../examples/curbside-city/peopleSpec';

const [from, to, ...words] = process.argv.slice(2);
if (!from || !to) throw Error('IN.glb OUT.glb [only=Idle,Walk] [cars]');
const only = words.find((w) => w.startsWith('only='))?.slice(5).split(',');
const file = readFileSync(from);
const length = file.readUInt32LE(12);
const g = JSON.parse(file.toString('utf8', 20, 20 + length));
const bin = file.subarray(28 + length, 28 + length + file.readUInt32LE(20 + length));
if (!g.nodes.some((n: { name: string }) => n.name === 'upperArmL')) throw Error('This person has no bones of ours yet: run ours.py first.');

// The sizes of this body, from its bones.
const offsets = {} as Record<HumanoidBone, THREE.Vector3>;
for (const b of HUMANOID_BONES) offsets[b] = new THREE.Vector3(...g.nodes.find((n: { name: string }) => n.name === b).translation);
const rest = {} as Record<HumanoidBone, THREE.Vector3>;
for (const b of HUMANOID_BONES) rest[b] = offsets[b].clone().add(HUMANOID_PARENT[b] ? rest[HUMANOID_PARENT[b]!] : new THREE.Vector3());
const both = (a: HumanoidBone, b: HumanoidBone) => (offsets[a].length() + offsets[b].length()) / 2;
const like = humanoidDims({ height: rest.head.y / 1.545 });
const grip = g.nodes.find((n: { name: string }) => n.name === 'gripR');
const dims: HumanoidDims = {
  ...like, offsets, hipY: rest.hips.y, ankle: (rest.footL.y + rest.footR.y) / 2,
  upperArm: both('lowerArmL', 'lowerArmR'), lowerArm: both('handL', 'handR'), thigh: both('shinL', 'shinR'), shin: both('footL', 'footR'),
  grip: { position: new THREE.Vector3(...grip.translation), quaternion: new THREE.Quaternion(...grip.rotation) },
};

// What of it touches the ground when it lies or kneels: some of its skin, on the bones it follows.
const view = (i: number) => {
  const a = g.accessors[i], v = g.bufferViews[a.bufferView], at = bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), n = a.count * ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 } as Record<string, number>)[a.type];
  return a.componentType === 5126 ? new Float32Array(bin.buffer.slice(at, at + n * 4)) : new Uint8Array(bin.buffer, at, n);
};
const skin = g.skins[0], inverse = view(skin.inverseBindMatrices), ground: BodyPoint[] = [];
const bones = skin.joints.map((j: number) => { const n = g.nodes[j].name; return n.startsWith('face_') ? 'head' : n.replace(/^(index(tip)?|finger(s|tips)|thumb)(?=[LR]$)/, 'hand'); }) as HumanoidBone[];
const matrices = bones.map((_, k) => new THREE.Matrix4().fromArray(inverse, k * 16));
for (const mesh of g.meshes) for (const p of mesh.primitives) {
  const pos = view(p.attributes.POSITION), joints = view(p.attributes.JOINTS_0), weights = view(p.attributes.WEIGHTS_0);
  for (let i = 0; i < pos.length / 3; i += 23) {
    const k = joints[i * 4], k2 = joints[i * 4 + 1], w = weights[i * 4 + 1], v = new THREE.Vector3().fromArray(pos, i * 3);
    if (bones[k] === 'head' && !skin.joints[k]) continue;
    const point: BodyPoint = { bone: bones[k], p: v.clone().applyMatrix4(matrices[k]) };
    if (w > 25 && bones[k2] !== bones[k]) point.blend = { bone: bones[k2], p: v.applyMatrix4(matrices[k2]), weight: w / (weights[i * 4] + w) };
    ground.push(point);
  }
}
const speeds = { walkSpeed: PEOPLE_WALK_SPEED, runSpeed: PEOPLE_RUN_SPEED, rideHip: PEOPLE_RIDE_HIP };
let clips = buildHumanoidClips(dims, ground, speeds);
if (words.includes('cars')) {
  const [{ boardClips, filmClips }, { bodySkeleton }] = await Promise.all([import('../../examples/curbside-city/people/doors'), import('../../examples/curbside-city/people/skeleton')]);
  const objects = {} as Record<HumanoidBone, THREE.Object3D>;
  for (const b of HUMANOID_BONES) { const o = (objects[b] = new THREE.Object3D()); o.name = b; o.position.copy(offsets[b]); if (HUMANOID_PARENT[b]) objects[HUMANOID_PARENT[b]!].add(o); }
  const skeleton = bodySkeleton(objects.root as never);
  clips = [...clips, ...boardClips(skeleton), ...filmClips(skeleton)];
}
if (only) {
  const gone = only.filter((n) => !clips.some((c) => c.name === n));
  if (gone.length) throw Error(`No such move: ${gone.join(', ')}. There are ${clips.map((c) => c.name).join(', ')}`);
  clips = clips.filter((c) => only.includes(c.name));
}

const chunks: Buffer[] = [Buffer.from(bin)];
let size = bin.length;
const add = (data: Float32Array, type: string, count: number, range = false): number => {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength), pad = -size & 3;
  if (pad) chunks.push(Buffer.alloc(pad));
  g.bufferViews.push({ buffer: 0, byteOffset: size + pad, byteLength: bytes.length });
  chunks.push(bytes);
  size += pad + bytes.length;
  return g.accessors.push({ bufferView: g.bufferViews.length - 1, componentType: 5126, count, type, ...(range && { min: [data[0]], max: [data[count - 1]] }) }) - 1;
};
g.animations ??= [];
for (const clip of clips) {
  const samplers: unknown[] = [], channels: unknown[] = [], times = new Map<string, number>();
  for (const track of clip.tracks) {
    const [name, path] = track.name.split('.'), node = g.nodes.findIndex((n: { name: string }) => n.name === name);
    if (node < 0 || (path !== 'quaternion' && path !== 'position')) throw Error(`What is ${track.name}?`);
    const t = Float32Array.from(track.times), key = t.join();
    if (!times.has(key)) times.set(key, add(t, 'SCALAR', t.length, true));
    samplers.push({ input: times.get(key), output: add(Float32Array.from(track.values), path === 'position' ? 'VEC3' : 'VEC4', t.length), interpolation: 'LINEAR' });
    channels.push({ sampler: samplers.length - 1, target: { node, path: path === 'position' ? 'translation' : 'rotation' } });
  }
  g.animations.push({ name: clip.name, samplers, channels });
}
const person = g.nodes.find((n: { extras?: { humanoid?: number } }) => n.extras?.humanoid);
Object.assign(person.extras, { walkSpeed: speeds.walkSpeed, runSpeed: speeds.runSpeed });
g.buffers[0].byteLength = size;
let text = Buffer.from(JSON.stringify(g));
text = Buffer.concat([text, Buffer.alloc(-text.length & 3, 32)]);
const body = Buffer.concat([...chunks, Buffer.alloc(-size & 3)]), head = Buffer.alloc(20), second = Buffer.alloc(8);
head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + body.length, 8); head.writeUInt32LE(text.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
second.writeUInt32LE(body.length, 0); second.writeUInt32LE(0x4e4942, 4);
writeFileSync(to, Buffer.concat([head, text, second, body]));
console.log(`${to.split('/').pop()}  ${(body.length / 1e6).toFixed(2)} MB  ${clips.length} moves  ${ground.length} points for the ground  legs ${(dims.thigh + dims.shin).toFixed(3)} m, arms ${(dims.upperArm + dims.lowerArm).toFixed(3)} m`);
