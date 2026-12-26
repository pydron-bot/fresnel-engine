import * as T from 'three/webgpu';
import {
  attribute,
  screenCoordinate,
  select,
  positionLocal,
  texture,
  uniform,
  uv,
  vec3,
  mix,
  sin,
  vec2,
  normalMap,
  normalView,
  positionViewDirection,
} from 'three/tsl';
import { library } from './cluster';
import { buildWind, type WindField } from '../../webgpu/foliage/wind';
import { atlasSize, pictures } from './pictures';
import { bayer4 } from '../../webgpu/foliage/impostor';
import type { DesignedTree } from './grow';

/** Lazy cluster and bark textures. Use 256 px on phone, 512 px on high. Dispose after the last grove.
 * Drain steps(tree.shape) with inSteps to paint a tree's textures between frames. Get paints them at once. */
export function treeMaps(high = false) {
  return library(high);
}

/** The share of light that shines through a leaf, most where it is seen from its edge. Near and far trees use the
 * same, or they would change their light where one gives way to the other. */
export const glow = (normal: typeof normalView) =>
  normal.dot(positionViewDirection).abs().oneMinus().mul(0.23).add(0.08);

/** World position in metres, yaw in radians and a positive uniform scale. */
export interface Plant {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
}
const noBoat = new T.Vector4();
const seasons = [0xb6cf92, 0xdddcc8, 0xe68640, 0xafc0c8];
/** The most draws a phone's grove takes, meshes and pictures together: about a third of a frame's 165.
 * Only more than 47 designs go beyond it, as each has its own picture. */
const phoneDraws = 60;
/** Seconds one level, or one view of a picture, takes to give way to the next. */
export const blend = 0.16;
// Three keeps up to 1,024 matrices in a uniform buffer and sends all of them with every draw. More than that go
// into an instance buffer, where only the part in use is sent.
const plenty = 128,
  streamed = 1025;
/** Send only the instances in use. */
export function send(attribute: T.InstancedBufferAttribute, count: number) {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}

/** Batch trees by design and distance. Copies placements. Tree meshes and maps remain owned by the caller.
 * Add group at the origin. Await warm before play. Omit distant pictures with distant=false to save atlas memory.
 * Call update before each render with camera, seconds elapsed, wind strength and season (spring 0 to winter 3).
 * Level -1 follows the camera: trees it cannot see count as pictures and are not drawn. Levels 0–3 force near, middle, far mesh or
 * picture. Trees cast no shadows. Dispose after use, also while warm still runs. What warm holds then goes when it ends.
 * When supplied, a shared wind field belongs to the caller, who advances it before update. */
export function grove(
  groups: { tree: DesignedTree; plants: Plant[] }[],
  maps: ReturnType<typeof treeMaps>,
  distant = true,
  sharedWind?: WindField,
) {
  for (const { plants } of groups) {
    for (const p of plants) {
      if (![p.x, p.y, p.z, p.yaw, p.scale].every(Number.isFinite) || p.scale <= 0)
        throw Error('Each tree needs a finite placement and positive scale.');
    }
  }
  const atlas = atlasSize(distant ? groups.length : 0, maps.side > 256);
  const group = new T.Group(),
    wind = sharedWind ?? buildWind();
  const batches = groups.map(({ tree, plants: input }) => {
    const plants = input.map((p) => ({ ...p }));
    const { shape } = tree,
      capacity = plants.length,
      room = capacity > plenty ? Math.max(capacity, streamed) : capacity;
    const { wood, normal, leaves } = maps.get(shape);
    const mat = new T.MeshStandardNodeMaterial({ side: T.DoubleSide, roughness: 0.9, alphaTest: 0.38 });
    const foliage = attribute<'vec4'>('aFoliage', 'vec4'),
      leaf = foliage.x;
    const base = texture(wood, uv()),
      sprig = texture(leaves, uv());
    const tint = uniform(new T.Color()),
      presence = uniform(1);
    const waving = wind.windAt(vec2(positionLocal.x, positionLocal.z));
    const sway = foliage.y
      .pow(2)
      .mul(Math.min(0.35, shape.height * 0.04))
      .add(foliage.z.mul(0.065))
      .add(foliage.x.mul(sin(wind.uTime.mul(6).add(positionLocal.x.mul(7))).mul(0.035)));
    // The local position already includes the instance transform. Preserve each tree’s planting.
    mat.positionNode = positionLocal.add(
      vec3(waving.x, 0, waving.y)
        .mul(sway)
        .mul(wind.uStrength.clamp(0, Math.min(1, shape.height * 0.35))),
    );
    mat.colorNode = mix(base.rgb, sprig.rgb.mul(tint), leaf).mul(attribute<'vec3'>('color', 'vec3'));
    // Use the same 4x4 screen pattern and signed convention as distant pictures.
    const fade = attribute<'float'>('aDesignFade', 'float');
    const threshold = bayer4(screenCoordinate.xy);
    const keep = select(fade.greaterThanEqual(0), fade.greaterThan(threshold), fade.abs().lessThanEqual(threshold));
    mat.opacityNode = mix(base.a, sprig.a.mul(presence), leaf).mul(select(keep, 1, 0));
    // Both faces of a cluster follow the crown, even where its folds turn away from the eye.
    // Three's NormalMapNode declaration omits the TSL vector extensions.
    const barkNormal = normalMap(texture(normal, uv()).xyz, vec2(0.35)) as unknown as typeof normalView;
    mat.normalNode = mix(barkNormal, normalView, leaf);
    mat.emissiveNode = sprig.rgb.mul(tint).mul(glow(normalView)).mul(foliage.w).mul(leaf);
    const tiers = tree.lod.map((geometry) => {
      // Instance attributes are local to this grove. Share the immutable vertex buffers.
      const view = new T.BufferGeometry();
      for (const [name, buffer] of Object.entries(geometry.attributes)) view.setAttribute(name, buffer);
      view.setIndex(geometry.index);
      view.setAttribute(
        'aDesignFade',
        new T.InstancedBufferAttribute(new Float32Array(room), 1).setUsage(T.DynamicDrawUsage),
      );
      const mesh = new T.InstancedMesh(view, mat, room);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      group.add(mesh);
      return mesh;
    });
    const far = distant ? pictures(tree, capacity, maps, wind, atlas) : undefined;
    if (far) {
      far.mesh.material.opacityNode = far.opacity.mul(select(keep, 1, 0));
      group.add(far.mesh);
    }
    const targets = new Int8Array(capacity);
    const matrices = plants.map((p) =>
      new T.Matrix4().makeRotationY(p.yaw).scale(new T.Vector3().setScalar(p.scale)).setPosition(p.x, p.y, p.z),
    );
    const current = new Int8Array(capacity).fill(-1),
      prior = current.slice(),
      progress = new Float32Array(capacity).fill(1);
    const box = tree.lod[0].boundingBox!;
    return {
      shape,
      // A ball round the crown's axis holds the tree at any yaw.
      middle: (box.max.y + box.min.y) / 2,
      radius: Math.hypot(
        Math.max(-box.min.x, box.max.x),
        Math.max(-box.min.z, box.max.z),
        (box.max.y - box.min.y) / 2,
      ),
      inView: new Uint8Array(capacity),
      wasInView: new Uint8Array(capacity),
      wanted: false,
      distant: 0.12,
      images: [wood, normal, leaves],
      current,
      prior,
      progress,
      tiers,
      mat,
      plants,
      matrices,
      far,
      targets,
      active: new Uint8Array(4),
      tint,
      presence,
      tris: tree.triangles,
    };
  });
  const order = batches.flatMap((batch) => batch.plants.map((p, i) => ({ batch, p, i, size: 0 })));
  const near: typeof order = [];
  const phone = maps.side === 256,
    limit = phone ? 59996 : 600000;
  let time = 0,
    disposed = false,
    warming = 0;
  // Leave two calls for a ground surface and the renderer's output pass.
  let calls = Infinity;
  const frustum = new T.Frustum(),
    ball = new T.Sphere(),
    seen = new T.Matrix4();
  function choose(camera: T.Camera, level: number, season: number) {
    if (level >= 0) {
      for (const b of batches) b.targets.fill(Math.min(level, b.far ? 3 : 2));
      return Infinity;
    }
    const eye = camera.position,
      parallel = camera.projectionMatrix.elements[15] === 1;
    frustum.setFromProjectionMatrix(
      seen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem,
      camera.reversedDepth,
    );
    near.length = 0;
    for (const b of batches) {
      b.wanted = false;
      // A bare crown loses many twigs in its picture. Where triangles are plenty it stays a mesh for longer.
      b.distant = season === 3 && !phone && !b.shape.evergreen ? 0.07 : 0.12;
    }
    for (const item of order) {
      const { p, i, batch } = item;
      const distance = parallel ? 1 : Math.max(0.01, Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z));
      item.size = (0.5 * camera.projectionMatrix.elements[5] * p.scale * batch.shape.height) / distance;
      // Twelve degrees and two metres more than the view, so that a turn finds its trees ready.
      ball.center.set(p.x, p.y + p.scale * batch.middle, p.z);
      ball.radius = p.scale * batch.radius + 2 + (parallel ? 0 : 0.2 * distance);
      const visible = frustum.intersectsSphere(ball);
      batch.inView[i] = visible ? 1 : 0;
      batch.targets[i] = batch.far ? 3 : 2;
      if (visible && (!batch.far || item.size > batch.distant * 0.96)) {
        near.push(item);
        batch.wanted = true;
      }
    }
    // First reserve a picture for every placement. Spend the rest on the
    // largest projected crowns, keeping room for neighbouring levels to overlap.
    if (distant) near.sort((a, b) => b.size - a.size);
    const designs = batches.length;
    // Up to five designs share 18 draws. More designs get more, up to the phone's share.
    calls =
      distant && phone
        ? Math.max(13, 18 - designs, Math.min(phoneDraws - designs, 4 * designs - 7))
        : Infinity;
    let waiting = 0;
    for (const b of batches) {
      b.active.fill(0);
      if (b.wanted) waiting++;
    }
    let remaining = distant ? limit - 2 * order.length : Infinity;
    for (const { batch, i, size } of near) {
      const { active, tris } = batch,
        old = batch.current[i];
      const large = (k: number, value: number) => size > value * (old === k ? 0.96 : 1);
      const best = large(0, 0.42) ? 0 : large(1, 0.22) ? 1 : large(2, batch.distant) || !batch.far ? 2 : 3;
      if (best === 3) continue;
      // Every design in view gets one level before any gets a second.
      const free = batch.wanted ? calls : calls - waiting;
      let l = best;
      while (
        l < 3 &&
        ((!active[l] && free <= 0) ||
          tris[l] - 2 > remaining - limit * (l === 0 ? 0.55 : l === 1 ? 0.29 : 0.11))
      )
        l++;
      // With no draw left for this size, share a finer level that is drawn anyway.
      if (l === 3)
        for (let k = best - 1; k >= 0; k--)
          if (active[k] && tris[k] - 2 <= remaining - limit * 0.11) {
            l = k;
            break;
          }
      if (l === 3) continue;
      if (batch.wanted) {
        batch.wanted = false;
        waiting--;
      }
      if (!active[l]) {
        active[l] = 1;
        calls--;
      }
      remaining -= tris[l] - 2;
      batch.targets[i] = l;
    }
    return remaining;
  }
  // What the last placement was made for. Nothing moves until one of these does.
  const before = new Float64Array(34).fill(NaN);
  let settled = false,
    stats = { draws: 0, triangles: 0, counts: [0, 0, 0, 0] };
  function moved(camera: T.Camera, season: number, level: number) {
    let changed = !settled;
    const is = (i: number, v: number) => {
      if (before[i] === v) return;
      before[i] = v;
      changed = true;
    };
    for (let i = 0; i < 16; i++) {
      is(i, camera.matrixWorld.elements[i]);
      is(16 + i, camera.projectionMatrix.elements[i]);
    }
    is(32, season);
    is(33, level);
    return changed;
  }
  function update(camera: T.Camera, dt: number, strength: number, season: number, level = -1) {
    if (
      !Number.isInteger(level) ||
      level < -1 ||
      level > 3 ||
      !Number.isInteger(season) ||
      season < 0 ||
      season > 3 ||
      !Number.isFinite(dt) ||
      !Number.isFinite(strength)
    )
      throw Error('Check detail, season, time and wind.');
    time += dt;
    if (!sharedWind) wind.update(dt, time, strength, camera, noBoat);
    camera.updateWorldMatrix(true, false);
    if (!moved(camera, season, level)) return { ...stats, counts: [...stats.counts] };
    settled = true;
    let draws = 0,
      triangles = 0;
    const counts = [0, 0, 0, 0];
    let spare = choose(camera, level, season);
    for (const {
      shape,
      current,
      prior,
      progress,
      plants,
      matrices,
      tiers,
      tint,
      presence,
      far,
      targets,
      active,
      tris,
      inView,
      wasInView,
    } of batches) {
      tint.value.setHex(seasons[shape.evergreen ? 1 : season]);
      presence.value = season === 3 && !shape.evergreen ? 0 : 1;
      if (far) {
        far.tint.value.copy(tint.value);
        far.presence.value = presence.value;
        far.mesh.count = 0;
      }
      for (const t of tiers) t.count = 0;
      function put(i: number, l: number, weight: number) {
        if (l === 3 && far) {
          // While its picture turns a tree takes a second card.
          if (far.put(i, plants[i], camera, weight, dt, spare >= 2)) {
            spare -= 2;
            settled = false;
          }
        } else {
          const m = tiers[l];
          m.geometry.getAttribute('aDesignFade').setX(m.count, weight);
          m.setMatrixAt(m.count++, matrices[i]);
          triangles += tris[l];
        }
      }
      for (let i = 0; i < plants.length; i++) {
        const l = targets[i];
        counts[l]++;
        const appears = !wasInView[i];
        wasInView[i] = inView[i];
        if (level < 0 && !inView[i]) {
          current[i] = -1;
          far?.forget(i);
          continue;
        }
        // Whatever comes into the margin round the view is there at once.
        if (level >= 0 || appears || current[i] === -1) {
          current[i] = l;
          progress[i] = 1;
        } else if (current[i] !== l) {
          const last = current[i];
          if (progress[i] < 1 && prior[i] === l) progress[i] = 1 - progress[i];
          else progress[i] = 0;
          prior[i] = last;
          current[i] = l;
        }
        progress[i] = Math.min(1, progress[i] + Math.max(0, dt) / blend);
        if (progress[i] < 1) {
          const extra = prior[i] === 3 ? 2 : tris[prior[i]];
          if (extra <= spare && (prior[i] === 3 || active[prior[i]] || calls > 0)) {
            spare -= extra;
            if (prior[i] !== 3 && !active[prior[i]]) {
              active[prior[i]] = 1;
              calls--;
            }
          } else progress[i] = 1;
        }
        const f = progress[i];
        if (f < 1) settled = false;
        if (far && l !== 3 && (f === 1 || prior[i] !== 3)) far.forget(i);
        if (f < 1) put(i, prior[i], f > 0 ? -f : 1);
        if (f > 0) put(i, l, f);
      }
      if (far) {
        far.flush();
        triangles += 2 * far.mesh.count;
        if (far.mesh.visible) draws++;
      }
      for (const t of tiers) {
        t.visible = t.count > 0;
        if (t.visible) {
          draws++;
          send(t.instanceMatrix, t.count);
          send(t.geometry.getAttribute('aDesignFade') as T.InstancedBufferAttribute, t.count);
        }
      }
    }
    stats = { draws, triangles, counts };
    return { draws, triangles, counts: [...counts] };
  }
  /** Compiling uploads again whatever was given back meanwhile, so this waits until no warm runs. */
  function free() {
    for (const b of batches) {
      for (const m of b.tiers) {
        m.dispose();
        m.geometry.dispose();
      }
      b.mat.dispose();
      b.far?.dispose();
      if (maps.disposed) for (const image of b.images) image.dispose();
    }
    if (!sharedWind) wind.dispose();
  }
  async function warm(renderer: T.WebGPURenderer, scene: T.Scene, camera: T.Camera, force: boolean) {
    let start = performance.now();
    for (const b of batches) {
      if (b.far)
        for (const _ of b.far.bake(force)) {
          if (performance.now() - start >= 6) {
            await new Promise<void>((done) => setTimeout(done, 0));
            if (disposed) return;
            start = performance.now();
          }
        }
      if (b.far) b.far.mesh.visible = true;
      for (const t of b.tiers) t.visible = true;
    }
    if (disposed) return;
    await renderer.compileAsync(scene, camera);
    if (disposed) return;
    // Exercise every pipeline once, without drawing the entire forest at near detail.
    for (let level = 0; level < (distant ? 4 : 3); level++) {
      update(camera, 0, 0, 1, level);
      for (const b of batches) {
        for (const t of b.tiers) t.count = Math.min(1, t.count);
        if (b.far) b.far.mesh.count = Math.min(1, b.far.mesh.count);
      }
      renderer.render(scene, camera);
    }
    for (const b of batches) b.current.fill(-1);
    settled = false;
    update(camera, 0, 0, 1);
  }
  return {
    group,
    update,
    atlasBytes: distant ? atlas.bytes * batches.length : 0,
    async warm(renderer: T.WebGPURenderer, scene: T.Scene, camera: T.Camera, force = false) {
      if (disposed) return;
      warming++;
      try {
        await warm(renderer, scene, camera, force);
      } finally {
        if (!--warming && disposed) free();
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      group.clear();
      group.removeFromParent();
      if (!warming) free();
    },
  };
}
