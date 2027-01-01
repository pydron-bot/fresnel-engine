import * as T from 'three/webgpu';
import {
  attribute,
  uv,
  vec2,
  vec3,
  uniform,
  texture,
  normalMap,
  mix,
  positionLocal,
  type normalView,
} from 'three/tsl';
import { blend, glow, send, type Plant, type treeMaps } from './grove';
import type { DesignedTree } from './grow';
import type { WindField } from '../../webgpu/foliage/wind';
import { family } from './kinds';
import { cut, picture } from './raster';

export function atlasSize(count: number, high: boolean) {
  const budget = (high ? 48 : 8) * 1024 ** 2,
    columns = high ? 16 : 8,
    rows = 2;
  let cell = high ? 128 : 64;
  while (cell > 8 && count * columns * rows * cell * cell * 8 > budget) cell /= 2;
  if (count * columns * rows * cell * cell * 8 > budget)
    throw Error('Too many different trees for the picture budget.');
  return { columns, rows, cell, bytes: columns * rows * cell * cell * 8 };
}

/** How far down the camera of the steepest ring looks, in radians. */
const steep = 0.92;

// Palms need a view halfway up. Three narrow portraits occupy the same
// two-cell strip, one strip per bearing. Fit the horizontal field to the
// projected crown and trunk so empty sky pays for the extra pitch.
function palmWidth(g: T.BufferGeometry, angle: number, w: number) {
  const pos = g.attributes.position,
    c = Math.cos(angle),
    s = Math.sin(angle);
  let radius = 0;
  for (let i = 0; i < pos.count; i++) radius = Math.max(radius, Math.abs(pos.getX(i) * c - pos.getZ(i) * s));
  return (2 * radius * w) / (w - 2);
}
// Retain CPU pixels for device recovery.
// The second image stores the local normal and a leaf mask for winter.
export function pictures(
  tree: DesignedTree,
  capacity: number,
  maps: ReturnType<typeof treeMaps>,
  wind: WindField,
  { columns, rows, cell, bytes }: ReturnType<typeof atlasSize>,
) {
  const g = tree.lod[0],
    box = g.boundingBox!,
    mid = (box.max.y + box.min.y) * 0.5;
  const extent =
    Math.max(
      box.max.y - box.min.y,
      2 * Math.hypot(Math.max(-box.min.x, box.max.x), Math.max(-box.min.z, box.max.z)),
    ) * 1.14;
  const palm = family(tree.shape.recipe.preset) === 'frond';
  const rings = palm ? 3 : rows,
    step = steep / (rings - 1);
  const width = palm ? 2 * Math.floor(cell / 3) : cell;
  const stride = palm ? cell * rows : cell * columns;
  const widths = Array.from({ length: columns }, (_, i) =>
    palm ? palmWidth(g, (i * 2 * Math.PI) / columns, width) : extent,
  );
  function image(srgb: boolean) {
    const t = new T.DataTexture(new Uint8Array(bytes / 2), stride, bytes / (8 * stride));
    t.magFilter = t.minFilter = T.LinearFilter;
    if (srgb) t.colorSpace = T.SRGBColorSpace;
    return t;
  }
  const paint = image(true),
    normal = image(false);
  const geometry = new T.PlaneGeometry(1, 1),
    material = new T.MeshStandardNodeMaterial({ alphaTest: 0.38, roughness: 0.9, side: T.DoubleSide });
  // Every tree may show two views at once while its picture turns.
  const room = capacity * 2;
  const offset = new T.InstancedBufferAttribute(new Float32Array(room * 2), 2).setUsage(T.DynamicDrawUsage);
  const fade = new T.InstancedBufferAttribute(new Float32Array(room), 1).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('aDesignCell', offset);
  geometry.setAttribute('aDesignFade', fade);
  const mesh = new T.InstancedMesh(geometry, material, room);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const slot = attribute<'vec2'>('aDesignCell', 'vec2');
  const at = palm
    ? slot.yx
        .mul(vec2(width, cell))
        .add(uv().mul(vec2(width - 1, cell - 1)))
        .add(0.5)
        .div(vec2(stride, columns * cell))
    : slot
        .add(
          uv()
            .mul((cell - 1) / cell)
            .add(0.5 / cell),
        )
        .div(vec2(columns, rows));
  const col = texture(paint, at),
    n = texture(normal, at),
    tint = uniform(new T.Color()),
    presence = uniform(1);
  const waving = wind.windAt(vec2(positionLocal.x, positionLocal.z));
  material.positionNode = positionLocal.add(
    vec3(waving.x, 0, waving.y)
      .mul(uv().y.pow(2))
      .mul(Math.min(0.29, extent * 0.035))
      .mul(wind.uStrength.clamp(0, 1)),
  );
  material.colorNode = mix(col.rgb, col.rgb.mul(tint), n.a);
  // Three's declaration of the normal map omits the vector functions.
  const facing = normalMap(n.xyz) as unknown as typeof normalView;
  material.normalNode = facing;
  material.emissiveNode = col.rgb.mul(glow(facing)).mul(n.a).mul(tint);
  const opacity = col.a.mul(mix(1, presence, n.a));
  const matrix = new T.Matrix4(),
    q = new T.Quaternion(),
    position = new T.Vector3(),
    size = new T.Vector3(),
    rot = new T.Euler();
  let ready = false;
  // The lowest and highest painted line of each view, in metres from its middle. Until it is painted, the box's.
  const tall = box.max.y - box.min.y;
  const low = new Float32Array(rings * columns).map(
    (_, i) => (tall / -2) * Math.cos(Math.floor(i / columns) * step),
  );
  const high = low.map((v) => -v);
  const view = new Int16Array(capacity).fill(-1),
    last = new Int16Array(capacity),
    turned = new Float32Array(capacity).fill(1);
  /** A line of the crown, known from the side (a) and from the steep ring (b), as seen from another pitch. */
  function line(span: Float32Array, col: number, pitch: number) {
    const ring = Math.min(rings - 2, Math.max(0, Math.floor(pitch / step)));
    const a = span[ring * columns + col],
      b = span[(ring + 1) * columns + col],
      local = pitch - ring * step;
    return a * Math.cos(local) + (local > 0 ? ((b - a * Math.cos(step)) / Math.sin(step)) * Math.sin(local) : 0);
  }
  function card(p: Plant, yaw: number, pitch: number, at: number, weight: number) {
    const i = mesh.count++,
      col = at % columns;
    offset.setXY(i, col, Math.floor(at / columns));
    fade.setX(i, weight);
    // The card faces the camera, which makes the picture as tall as from its own ring. Give it the height that the
    // crown has from here, with its foot where the trunk stands.
    const bottom = line(low, col, pitch),
      top = line(high, col, pitch);
    const stretch = Math.max(0.2, (top - bottom) / Math.max(1e-3, high[at] - low[at]));
    const rise = p.scale * (bottom - low[at] * stretch);
    position.set(
      p.x - Math.sin(pitch) * Math.sin(yaw) * rise,
      p.y + p.scale * mid + Math.cos(pitch) * rise,
      p.z - Math.sin(pitch) * Math.cos(yaw) * rise,
    );
    size.set(p.scale * widths[col], p.scale * extent * stretch, p.scale * extent);
    q.setFromEuler(rot.set(-pitch, yaw, 0, 'YXZ'));
    mesh.setMatrixAt(i, matrix.compose(position, q, size));
  }
  return {
    mesh,
    opacity,
    tint,
    presence,
    bytes,
    *bake(force: boolean) {
      if (ready && !force) return;
      ready = false;
      for (let row = 0; row < rings; row++)
        for (let col = 0; col < columns; col++) {
          const { cover, rgb, surface } = picture(
            cell,
            g,
            (col * 2 * Math.PI) / columns,
            extent,
            mid,
            maps.get(tree.shape),
            row * step,
            palm ? (widths[col] * cell) / width : undefined,
          );
          const rgba = paint.image.data!,
            norm = normal.image.data!;
          let first = cell,
            end = 0;
          for (let y = 0; y < cell; y++)
            for (let x = 0; x < width; x++) {
              const i = y * cell + x + (cell - width) / 2,
                p = 4 * (((palm ? col : row) * cell + y) * stride + (palm ? row : col) * width + x);
              let sample = i;
              // Bleed the closest silhouette colour into the first transparent pixel.
              if (!cover[i]) {
                if (cover[i - 1]) sample = i - 1;
                else if (cover[i + 1]) sample = i + 1;
                else if (cover[i - cell]) sample = i - cell;
                else if (cover[i + cell]) sample = i + cell;
              }
              for (let k = 0; k < 3; k++) rgba[p + k] = rgb[sample * 3 + k];
              rgba[p + 3] = cover[i];
              if (cover[i] >= cut) {
                first = Math.min(first, y);
                end = y + 1;
              }
              for (let k = 0; k < 4; k++) norm[p + k] = surface[sample * 4 + k];
            }
          if (end > first) {
            low[row * columns + col] = (first / cell - 0.5) * extent;
            high[row * columns + col] = (end / cell - 0.5) * extent;
          }
          yield;
        }
      paint.needsUpdate = normal.needsUpdate = true;
      ready = true;
    },
    /** Place tree i, seen as a mesh or not at all until now, or turn its picture. Returns whether it turns:
     * if there is room, one view gives way to the next and takes a second card meanwhile. */
    put(i: number, p: Plant, camera: T.Camera, weight: number, dt: number, room: boolean) {
      const dx = camera.position.x - p.x,
        dz = camera.position.z - p.z;
      const yaw = Math.atan2(dx, dz);
      const pitch = Math.atan2(camera.position.y - p.y - p.scale * mid, Math.hypot(dx, dz));
      const turn = ((yaw - p.yaw) * columns) / (2 * Math.PI);
      const now = view[i];
      // A little further than half way, so that nobody stands where it flickers.
      const off = now < 0 ? Infinity : (now % columns) - turn;
      const beside = Math.abs(off - columns * Math.round(off / columns)) <= 0.56;
      const previous = Math.floor(now / columns);
      const ring =
        now >= 0 && Math.abs(pitch - previous * step) <= step / 2 + 0.03
          ? previous
          : Math.max(0, Math.min(rings - 1, Math.round(pitch / step)));
      if (now < 0 || (weight === 1 && turned[i] === 1 && (!beside || ring !== Math.floor(now / columns)))) {
        const col = beside ? now % columns : ((Math.round(turn) % columns) + columns) % columns;
        view[i] = ring * columns + col;
        last[i] = now;
        turned[i] = now < 0 || !room ? 1 : 0;
      }
      if (weight < 1) turned[i] = 1;
      turned[i] = Math.min(1, turned[i] + Math.max(0, dt) / blend);
      const f = turned[i];
      if (f < 1 && room) {
        card(p, yaw, pitch, last[i], f > 0 ? -f : 1);
        if (f > 0) card(p, yaw, pitch, view[i], f);
        return true;
      }
      turned[i] = 1;
      card(p, yaw, pitch, view[i], weight);
      return false;
    },
    /** Tree i shows no picture. The next one begins with the view nearest to the camera. */
    forget(i: number) {
      view[i] = -1;
      turned[i] = 1;
    },
    flush() {
      mesh.visible = !!mesh.count;
      if (!mesh.visible) return;
      send(mesh.instanceMatrix, mesh.count);
      send(offset, mesh.count);
      send(fade, mesh.count);
    },
    dispose() {
      mesh.dispose();
      geometry.dispose();
      material.dispose();
      paint.dispose();
      normal.dispose();
    },
  };
}
