import * as T from 'three/webgpu';
import type { Point } from './pattern';

// A small monochrome ink wash. Coordinates use the same millimetre ruler
// as the pattern. The two halves share the face but have different seams.
const width = 768,
  height = 1024;
export function inkCoordinates([x, y]: Point, night: boolean) {
  return [(night ? 0.75 : 0.25) + x / 1200, y / 1600];
}
export function drawnLines() {
  const data = new Uint8Array(width * height * 4).fill(255);
  for (const night of [false, true]) {
    const mark = (path: number[][], size = 2) => {
      const points = path.map(([x, y]) => {
        const [u, v] = inkCoordinates([x, y, 0], night);
        return new T.Vector2(u * width - 0.5, v * height - 0.5);
      });
      const a = new T.Vector2(),
        b = new T.Vector2();
      for (let j = 1; j < points.length; j++) {
        const start = points[j - 1],
          end = points[j];
        a.subVectors(end, start);
        for (let y = Math.floor(Math.min(start.y, end.y) - 3); y <= Math.ceil(Math.max(start.y, end.y) + 3); y++)
          for (
            let x = Math.floor(Math.min(start.x, end.x) - 3);
            x <= Math.ceil(Math.max(start.x, end.x) + 3);
            x++
          ) {
            b.set(x, y).sub(start);
            const t = T.MathUtils.clamp(b.dot(a) / a.lengthSq(), 0, 1);
            const d = b.addScaledVector(a, -t).length();
            const taper = 0.34 + 0.66 * Math.sin((Math.PI * (j - 1 + t)) / (points.length - 1));
            const k = (y * width + x) * 4;
            const tone = Math.min(
              data[k],
              Math.round(255 * (0.23 + 0.77 * T.MathUtils.smoothstep(d, 0, size * taper))),
            );
            data[k] = data[k + 1] = data[k + 2] = tone;
          }
      }
    };
    for (const s of [-1, 1]) {
      mark(
        [
          [s * 79, 1369],
          [s * 57, 1342],
          [s * 34, 1325],
          [s * 19, 1322],
        ],
        1.7,
      );
      mark(
        [
          [s * 24, 1524],
          [s * 58, 1497],
          [s * 73, 1472],
          [s * 82, 1443],
        ],
        1.7,
      );
      mark(
        [
          [s * 92, 1251],
          [s * 117, 1221],
          [s * 127, 1184],
          [s * 120, 1141],
        ],
        2.4,
      );
      mark([
        [s * 204, 966],
        [s * 181, 960],
        [s * 166, 937],
      ]);
      mark([
        [s * 157, 884],
        [s * 179, 855],
        [s * 203, 846],
      ]);
      if (night) {
        mark([
          [s * 115, 991],
          [s * 100, 916],
          [s * 97, 854],
          [s * 102, 813],
        ]);
        mark(
          [
            [s * 73, 778],
            [s * 92, 628],
            [s * 117, 502],
          ],
          1.55,
        );
      } else {
        mark([
          [s * 64, 962],
          [s * 90, 921],
          [s * 102, 877],
        ]);
        mark([
          [s * 134, 903],
          [s * 110, 852],
          [s * 80, 841],
        ]);
        mark([
          [s * 46, 204],
          [s * 79, 170],
          [s * 134, 150],
        ]);
        mark([
          [s * 128, 139],
          [s * 86, 123],
          [s * 75, 111],
        ]);
      }
    }
    mark(
      night
        ? [
            [-158, 440],
            [0, 437],
            [161, 440],
          ]
        : [
            [-134, 831],
            [0, 827],
            [131, 831],
          ],
    );
  }
  const texture = new T.DataTexture(data, width, height);
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
