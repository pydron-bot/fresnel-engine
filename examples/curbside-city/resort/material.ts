/**
 * Palmera's one material: what a surface is made of comes from its colour's alpha (`mesher.ts` FINISH), and a wall's
 * windows, the rooms behind them and who is still up from its `aFace`. Pastel plaster, chrome, neon that burns at
 * night and goes out with the power, pools, tiles, canvas.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { addWorldLight, powerAt, worldLight } from '../../../src/kits/urban/index';
import { setShadowCut } from '../../../src/webgpu/core/shadowCut';
import { type N } from '../island/ubTsl';
import { resortShadeNative } from './resortNative';
import { FINISH } from './mesher';

/** `walls`: it has windows (`aFace`). `afloat`: it rides the water (`aBerth`: its middle, how long it is, its own time). `chase`: its lights run round (m from its middle). */
export interface ResortLook { walls?: boolean; afloat?: boolean; chase?: boolean }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { attribute, clamp, float, fwidth, max, normalWorldGeometry, positionGeometry, positionWorld, sin, varying, vec3, vec4 } = TSL as any;

/** How high a storey is, m. */
const HIGH = 3.4;

export function resortMaterial(phone: boolean, { walls = false, afloat = false, chase = false }: ResortLook = {}): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial();
  m.name = `palmera-resort${walls ? '-walls' : ''}${afloat ? '-afloat' : ''}${chase ? '-chase' : ''}`;
  const paint: N = varying(attribute('color', 'vec4'), 'vResortPaint'), face: N = walls ? varying(attribute('aFace', 'vec4'), 'vResortFace') : null;
  const time = worldLight.time;
  const px = walls ? clamp(max(fwidth(face.x).mul(face.w), fwidth(face.y).mul(HIGH)), 0.004, 0.6) : float(0);
  const packed = resortShadeNative(walls, phone, chase, positionWorld, normalWorldGeometry, positionGeometry, paint, face, px, powerAt(positionWorld.xz)).toVar('resortOut');
  const col0 = packed.element(0);
  m.colorNode = vec4(col0.xyz, 1);
  m.roughnessNode = clamp(float(1).sub(col0.w), 0.06, 1);
  m.metalness = 0;
  m.emissiveNode = packed.element(1).xyz;
  if (afloat) {
    // A slow roll and a lift, each boat in its own time; the long ones barely.
    const berth: N = attribute('aBerth', 'vec4'), own = berth.w.mul(6.283), off = positionGeometry.xz.sub(berth.xy), ease = clamp(float(9).div(berth.z), 0.12, 1);
    const roll = sin(time.mul(0.9).add(own)).mul(0.035).mul(ease), pitch = sin(time.mul(0.63).add(own.mul(2.1))).mul(0.02).mul(ease);
    m.positionNode = positionGeometry.add(vec3(positionGeometry.y.mul(roll), sin(time.mul(0.75).add(own.mul(1.7))).mul(0.07).mul(ease).sub(off.x.mul(roll)).sub(off.y.mul(pitch)), positionGeometry.y.mul(pitch)));
    m.userData.onGround = true;
  }
  addWorldLight(m, { sirens: true, blasts: true });
  setShadowCut(m, () => {});
  void FINISH;
  return m;
}
