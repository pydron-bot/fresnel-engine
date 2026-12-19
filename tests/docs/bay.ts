import { TileStream, bayLaunchWeather, createBaySession } from 'fresnel-engine/experimental';

export function startQuay(search: string) {
  const weather = bayLaunchWeather(search);
  const session = createBaySession('quay');
  const visible = new Map<string, { data: unknown[]; lod: number }>();
  const cells = new TileStream<unknown[]>({
    capacity: 9,
    concurrency: 2,
    async load(id, signal) {
      const response = await fetch('./bay-cells/' + encodeURIComponent(id) + '.json', { signal });
      if (!response.ok) throw Error('Cell unavailable');
      const data: unknown = await response.json();
      if (!Array.isArray(data)) throw Error('Invalid cell');
      return data;
    },
    mount(id, data, lod) {
      visible.set(id, { data, lod });
    },
    unmount(id) {
      visible.delete(id);
    },
  });
  return {
    frame(dt: number, x: number, z: number, open: boolean) {
      cells.update([{ id: '0-0', lod: 0 }], 1);
      session.update(dt, x, z, open);
      return { visible, open: session.open, peers: session.players, grip: weather?.ground.grip ?? 1 };
    },
    dispose() {
      cells.dispose();
      session.dispose();
    },
  };
}
