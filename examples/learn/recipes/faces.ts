import { Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import { gpu } from 'fresnel-engine';
import * as x from 'fresnel-engine/characters';
import { SpeechMeter, speechLike } from 'fresnel-engine/experimental';

/** Two faces in one draw: one is happy and speaks, one is afraid. Both look at the same spot. */
export async function twoFaces() {
  const { renderer } = await gpu.createGpuRenderer({ antialias: false });
  const scene = new Scene(), camera = new PerspectiveCamera(30, 1, 0.05, 50), faces = new x.LivelyFaces(2), spot = new Vector3(0.6, 1.7, 1.4);
  camera.position.set(0, 1.6, 1.4);
  scene.add(faces.mesh);
  x.livelyFaceGlint.value = 0.9; // the sky in their eyes; 0 at night
  const moods: x.FaceMood[] = ['happy', 'afraid'];
  const people = moods.map((mood, i) => {
    const face = faces.add(new x.LivelyFace({ skin: 0xc08a66, hair: 0x2b1c14, ...x.someFace(i + 1), hairStyle: x.HAIR_STYLES[2 + i * 2] }, x.humanoidDims())), motion = new x.FaceMotion(i + 1);
    face.matrix.copy(face.fit);
    face.matrix.elements[12] = i * 0.4 - 0.2;
    motion.mood = mood;
    motion.look(spot);
    return { face, motion };
  });
  for (let i = 0; i < 60; i++) {
    people[0].motion.loudness = speechLike(i / 60, 1);
    for (const { face, motion } of people) motion.update(1 / 60, face, face.matrix);
    faces.update();
    renderer.render(scene, camera);
  }
  const amount = (i: number, shape: x.FaceShape) => people[i].face.shapes[x.FACE_SHAPES.indexOf(shape)];
  const result = { cuts: x.HAIR_STYLES.length, drawn: faces.mesh.count, smile: amount(0, 'smile') > 0.4, fear: amount(1, 'browSad') > 0.6, moods: x.FACE_MOODS.length };
  faces.dispose();
  renderer.dispose();
  return result;
}

/** A body gives its still head away for one that moves. */
export function headOff() {
  const asset = x.buildHumanoid('Clerk', { palette: {} }), rig = x.buildHumanoidRig(asset.dims);
  for (const part of asset.parts) if (part.lod === 0) {
    const mesh = new Mesh(part.geometry);
    mesh.name = part.name;
    rig.bones[part.bone].add(mesh);
  }
  return x.dropHeadParts(rig.root, true);
}

/** How far the mouth should open, from what is heard. */
export function hearSpeech() {
  const context = new AudioContext(), voice = context.createGain();
  voice.connect(context.destination);
  const meter = new SpeechMeter(voice), loudness = meter.read();
  meter.dispose();
  void context.close();
  return loudness;
}
