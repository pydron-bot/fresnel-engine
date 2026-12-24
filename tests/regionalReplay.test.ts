import { afterEach, describe, expect, it, vi } from 'vitest';
import { Mesh, MeshBasicMaterial, OrthographicCamera, Vector3 } from 'three/webgpu';
import { GhostTrack } from '../src/experimental/ghostTrack';
import { nightKey } from '../examples/curbside-city/nightCircuit';
import { showcaseSaves } from '../examples/curbside-city/workshop/profile';
import { regionalRoutes } from '../examples/curbside-city/regionalRoutes';
import { makeBoard } from '../examples/replay/board';
import { routes, selection } from '../examples/replay/tracks';
import atlas from '../examples/replay/regions.json';

const regions = ['lowkey', 'northridge', 'testlake', 'sterling', 'northpass', 'palmera'] as const;
afterEach(() => vi.unstubAllGlobals());

describe('After Hours replay boards', () => {
  it('leaves TETHER and City defaults intact and offers a preview in every region without storage', () => {
    vi.stubGlobal('localStorage', {
      getItem() {
        throw Error('storage blocked');
      },
    });
    const list = routes();
    expect(list.map((row) => row.map)).toEqual([undefined, 'city', ...regions]);
    expect(selection(list, new URLSearchParams())).toBe(0);
    expect(selection(list, new URLSearchParams('game=city'))).toBe(1);
    for (const map of regions) {
      const row = list[selection(list, new URLSearchParams('game=city&map=' + map))];
      expect(row.map).toBe(map);
      expect(row.source).toBe('Illustrative route');
      const path = row.track.toJSON();
      const points = new Set<string>();
      for (let i = 0; i < path.length; i += 4) points.add(path[i + 1] + ',' + path[i + 2]);
      const mission = regionalRoutes[map][0];
      for (const [x, z] of [mission.start!, ...mission.gates]) {
        expect(points.has(Math.round(x * 100) + ',' + Math.round(z * 100))).toBe(true);
      }
    }
  });

  it('prefers each map’s recorded ghosts and keeps the TETHER sortie and original City key separate', () => {
    const storage = new Map<string, string>();
    for (const [i, map] of (['city', ...regions] as const).entries()) {
      storage.set(
        showcaseSaves + nightKey(map),
        JSON.stringify([0, 1, 2].map((j) => ({ time: 1, stars: 2, ghost: [0, i, j, 0, 200, i + 1, j + 1, 0] }))),
      );
    }
    storage.set('tether.nightfall.route.1', JSON.stringify([0, 9, 9, 0, 200, 10, 10, 0]));
    vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k) });
    const list = routes();
    expect(list[selection(list, new URLSearchParams())].source).toBe('Your last sortie');
    expect(list[selection(list, new URLSearchParams('game=city'))].title).toBe('Signal Run');
    for (const [i, map] of regions.entries()) {
      expect(list[selection(list, new URLSearchParams('game=' + map))].source).toBe('Your fastest run');
      const local = list.filter((row) => row.map === map && row.source === 'Your fastest run');
      expect(local.map((r) => r.title)).toEqual(regionalRoutes[map].map((r) => r.name));
      for (const [j, row] of local.entries()) expect(row.track.toJSON().slice(1, 3)).toEqual([i + 1, j]);
    }
  });

  it('covers every regional gate pair with its own authored road', () => {
    for (const region of regions)
      for (const { start, gates } of regionalRoutes[region]) {
        let from = start!;
        for (const to of gates) {
          const match = atlas[region].lines.some((road) => {
            const a = road.slice(1, 3).join(),
              b = road.slice(-2).join();
            const begin = from.map(Math.round).join(),
              end = to.map(Math.round).join();
            return (a === begin && b === end) || (a === end && b === begin);
          });
          expect(match, region + ' ' + from + ' to ' + to).toBe(true);
          from = to;
        }
      }
  });

  it('frames all regional courses on phone and desktop, without a GPU', () => {
    // Canvas methods record no pixels. Test Three’s actual camera transforms.
    const noop = () => {};
    const context = {
      fillRect: noop,
      scale: noop,
      translate: noop,
      beginPath: noop,
      moveTo: noop,
      lineTo: noop,
      fill: noop,
      stroke: noop,
      setLineDash: noop,
    };
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
    const camera = new OrthographicCamera();
    for (const example of routes()) {
      if (!example.map || example.map === 'city') continue;
      for (const contract of regionalRoutes[example.map]) {
        const track = new GhostTrack();
        [contract.start!, ...contract.gates].forEach(([x, z], i) => track.record(0.2 * i, x, z, 0));
        const board = makeBoard({ ...example, ...contract, track });
        const plane = board.scene.children.find((o) => o instanceof Mesh && o.material.map) as Mesh;
        expect(plane).toBeTruthy();
        const release = vi.fn();
        if (plane.material instanceof MeshBasicMaterial) {
          const texture = plane.material.map!;
          const image = texture.image as HTMLCanvasElement;
          expect(Math.max(image.width, image.height)).toBe(1024);
          texture.addEventListener('dispose', release);
        }
        for (const aspect of [390 / 600, 852 / 194, 1100 / 635])
          for (const azimuth of [0, 0.48, 1.7, 3.8])
            for (const plan of [false, true]) {
              board.render(camera, 0, azimuth, plan, false, aspect);
              camera.updateMatrixWorld();
              for (const [x, z] of [contract.start!, ...contract.gates]) {
                const ndc = new Vector3(x, 0, z).project(camera);
                expect(Math.max(Math.abs(ndc.x), Math.abs(ndc.y), Math.abs(ndc.z))).toBeLessThan(1);
              }
            }
        board.dispose();
        expect(release).toHaveBeenCalledOnce();
      }
    }
  });
});
